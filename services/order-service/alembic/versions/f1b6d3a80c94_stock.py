"""«Склад»: balances of every branch, rolls and documents; the balances of the nomenclature move into them

Revision ID: f1b6d3a80c94
Revises: e6fa1c4d8b59
Create Date: 2026-12-30 02:23:49.607063

Everything entered in «Номенклатура» goes to the first branch, which was the only stock. The old values stay in the JSON
of nom_items and are not read any more. Orders that are ready already get no write-off: the entered balances are actual.
"""
import uuid
from datetime import datetime
from typing import Sequence, Union
from zoneinfo import ZoneInfo

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'f1b6d3a80c94'
down_revision: Union[str, None] = 'e6fa1c4d8b59'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ITEMS = sa.table('nom_items', *(sa.column(c) for c in ('id', 'carrier')), sa.column('sizes', sa.JSON), sa.column('rollWidths', sa.JSON))
BALANCES = sa.table('stock_balances', sa.column('itemId'), sa.column('sizeId'), sa.column('branchId', sa.UUID), sa.column('qty'))
ROLLS = sa.table(
    'stock_rolls', sa.column('id', sa.UUID), sa.column('branchId', sa.UUID), sa.column('openedAt', sa.Date),
    *(sa.column(c) for c in ('number', 'itemId', 'sizeId', 'lengthM', 'restMp', 'status', 'inTransit')),
)
COUNTERS = sa.table('order_counters', sa.column('key'), sa.column('last'))


def _split(total: float, length: float) -> list[float]:
    """metres → whole rolls and the rest of an open one"""
    if length <= 0 or total / length > 200:
        return [total] if total > 0 else []
    whole = int(total // length)
    rest = round(total - whole * length, 2)
    return [length] * whole + ([rest] if rest > 0 else [])


def _move_balances() -> None:
    db = op.get_bind()
    branch = db.execute(sa.text('SELECT id FROM branches ORDER BY "createdAt", id LIMIT 1')).scalar()
    today = datetime.now(ZoneInfo('Europe/Kyiv')).date()
    balances: dict[tuple[int, str], float] = {}
    rolls: list[dict] = []
    for i in db.execute(sa.select(ITEMS).order_by(ITEMS.c.id)).mappings():
        if i['carrier'] != 'roll':
            for s in i['sizes'] or []:
                if s.get('stock'):
                    balances[i['id'], s['id']] = round(balances.get((i['id'], s['id']), 0) + s['stock'], 2)
            continue
        for w in i['rollWidths'] or []:
            for rest in _split(round(w.get('restMp') or 0, 2), w['lengthM']):
                whole = rest == w['lengthM']
                rolls.append({
                    'id': uuid.uuid4(), 'number': f'R-{len(rolls) + 1:04d}', 'itemId': i['id'], 'sizeId': w['id'], 'branchId': branch,
                    'lengthM': w['lengthM'], 'restMp': rest, 'status': 'new' if whole else 'open', 'openedAt': None if whole else today,
                    'inTransit': None,
                })
    if (balances or rolls) and not branch:
        raise RuntimeError('There are balances, but no branch to put them in: nothing is changed')
    if balances:
        op.bulk_insert(BALANCES, [{'itemId': i, 'sizeId': s, 'branchId': branch, 'qty': q} for (i, s), q in balances.items()])
    if rolls:
        op.bulk_insert(ROLLS, rolls)
    op.bulk_insert(COUNTERS, [{'key': k, 'last': n} for k, n in (('ПН', 0), ('СП', 0), ('ПО', 0), ('ПМ', 0), ('R', len(rolls)))])


def _balances_back() -> None:
    """The sums of all branches as they are now return to the nomenclature; the documents are lost."""
    db = op.get_bind()
    sums = {(i, s): float(q) for i, s, q in db.execute(sa.text(
        'SELECT "itemId", "sizeId", sum(qty) FROM (SELECT "itemId", "sizeId", qty FROM stock_balances'
        ' UNION ALL SELECT "itemId", "sizeId", "restMp" FROM stock_rolls WHERE status <> \'closed\') x GROUP BY 1, 2'
    ))}
    for i in db.execute(sa.select(ITEMS)).mappings().all():
        sizes = [{**s, 'stock': sums.get((i['id'], s['id']), 0)} for s in i['sizes'] or []]
        widths = [{**w, 'restMp': sums.get((i['id'], w['id']), 0)} for w in i['rollWidths'] or []]
        db.execute(sa.update(ITEMS).where(ITEMS.c.id == i['id']).values(sizes=sizes, rollWidths=widths))
    db.execute(sa.delete(COUNTERS).where(COUNTERS.c.key.in_(('ПН', 'СП', 'ПО', 'ПМ', 'R'))))


def upgrade() -> None:
    op.create_table('stock_aliases',
    sa.Column('supplierId', sa.String(length=64), nullable=False),
    sa.Column('text', sa.String(length=300), nullable=False),
    sa.Column('itemId', sa.Integer(), nullable=False),
    sa.Column('sizeId', sa.String(length=64), nullable=False),
    sa.Column('perPack', sa.Float(), nullable=False),
    sa.ForeignKeyConstraint(['itemId'], ['nom_items.id'], ),
    sa.ForeignKeyConstraint(['supplierId'], ['dictionary_rows.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('supplierId', 'text')
    )
    op.create_table('stock_balances',
    sa.Column('itemId', sa.Integer(), nullable=False),
    sa.Column('sizeId', sa.String(length=64), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('qty', sa.Numeric(precision=14, scale=2, asdecimal=False), nullable=False),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['itemId'], ['nom_items.id'], ),
    sa.PrimaryKeyConstraint('itemId', 'sizeId', 'branchId')
    )
    op.create_table('stock_packs',
    sa.Column('itemId', sa.Integer(), nullable=False),
    sa.Column('sizeId', sa.String(length=64), nullable=False),
    sa.Column('perPack', sa.Float(), nullable=False),
    sa.ForeignKeyConstraint(['itemId'], ['nom_items.id'], ),
    sa.PrimaryKeyConstraint('itemId', 'sizeId')
    )
    op.create_table('stock_rolls',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('itemId', sa.Integer(), nullable=False),
    sa.Column('sizeId', sa.String(length=64), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('lengthM', sa.Numeric(precision=14, scale=2, asdecimal=False), nullable=False),
    sa.Column('restMp', sa.Numeric(precision=14, scale=2, asdecimal=False), nullable=False),
    sa.Column('status', sa.String(length=8), nullable=False),
    sa.Column('openedAt', sa.Date(), nullable=True),
    sa.Column('inTransit', sa.String(length=16), nullable=True),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['itemId'], ['nom_items.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('number')
    )
    op.create_index(op.f('ix_stock_rolls_itemId'), 'stock_rolls', ['itemId'], unique=False)
    op.create_table('stock_docs',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('type', sa.String(length=12), nullable=False),
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('toBranchId', sa.UUID(), nullable=True),
    sa.Column('state', sa.String(length=12), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('canceledAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('canceledBy', sa.String(), nullable=True),
    sa.Column('comment', sa.Text(), nullable=False),
    sa.Column('reason', sa.String(), nullable=True),
    sa.Column('summary', sa.Text(), nullable=False),
    sa.Column('amount', sa.Numeric(precision=14, scale=2, asdecimal=False), nullable=True),
    sa.Column('orderId', sa.UUID(), nullable=True),
    sa.Column('supplierId', sa.String(length=64), nullable=True),
    sa.Column('invoiceNo', sa.String(), nullable=False),
    sa.Column('data', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.ForeignKeyConstraint(['supplierId'], ['dictionary_rows.id'], ),
    sa.ForeignKeyConstraint(['toBranchId'], ['branches.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_stock_docs_at'), 'stock_docs', ['at'], unique=False)
    op.create_index(op.f('ix_stock_docs_branchId'), 'stock_docs', ['branchId'], unique=False)
    op.create_index(op.f('ix_stock_docs_orderId'), 'stock_docs', ['orderId'], unique=False)
    op.create_index(op.f('ix_stock_docs_type'), 'stock_docs', ['type'], unique=False)
    op.create_table('stock_lines',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('docId', sa.UUID(), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('itemId', sa.Integer(), nullable=False),
    sa.Column('sizeId', sa.String(length=64), nullable=False),
    sa.Column('roll', sa.String(length=16), nullable=True),
    sa.Column('qty', sa.Numeric(precision=14, scale=2, asdecimal=False), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('cost', sa.Numeric(precision=14, scale=6, asdecimal=False), nullable=False),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['docId'], ['stock_docs.id'], ),
    sa.ForeignKeyConstraint(['itemId'], ['nom_items.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_stock_lines_docId'), 'stock_lines', ['docId'], unique=False)
    op.create_index('ix_stock_lines_item_size', 'stock_lines', ['itemId', 'sizeId'], unique=False)
    _move_balances()


def downgrade() -> None:
    _balances_back()
    op.drop_index('ix_stock_lines_item_size', table_name='stock_lines')
    op.drop_index(op.f('ix_stock_lines_docId'), table_name='stock_lines')
    op.drop_table('stock_lines')
    op.drop_index(op.f('ix_stock_docs_type'), table_name='stock_docs')
    op.drop_index(op.f('ix_stock_docs_orderId'), table_name='stock_docs')
    op.drop_index(op.f('ix_stock_docs_branchId'), table_name='stock_docs')
    op.drop_index(op.f('ix_stock_docs_at'), table_name='stock_docs')
    op.drop_table('stock_docs')
    op.drop_index(op.f('ix_stock_rolls_itemId'), table_name='stock_rolls')
    op.drop_table('stock_rolls')
    op.drop_table('stock_packs')
    op.drop_table('stock_balances')
    op.drop_table('stock_aliases')
