"""Import from BAF: its journal, codes, old orders and money paid there; only new tables and empty columns

Revision ID: c3f8a5d16e42
Revises: a7e4c2f19d63
Create Date: 2026-12-30 03:19:36.486101

Nothing entered before changes: no order is made from an old one yet, so «bafPaid» of every order is 0.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'c3f8a5d16e42'
down_revision: Union[str, None] = 'a7e4c2f19d63'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('baf_links',
    sa.Column('kind', sa.String(length=12), nullable=False),
    sa.Column('code', sa.String(length=64), nullable=False),
    sa.Column('ref', sa.String(length=36), nullable=False),
    sa.Column('data', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.PrimaryKeyConstraint('kind', 'code')
    )
    op.create_index('ix_baf_links_ref', 'baf_links', ['kind', 'ref'], unique=False)
    op.create_table('baf_imports',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('key', sa.String(length=64), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('authorId', sa.UUID(), nullable=True),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('files', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('result', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('undoneAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('undoneBy', sa.String(), nullable=True),
    sa.ForeignKeyConstraint(['authorId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('key')
    )
    op.create_index(op.f('ix_baf_imports_at'), 'baf_imports', ['at'], unique=False)
    op.create_table('baf_import_rows',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('importId', sa.UUID(), nullable=False),
    sa.Column('kind', sa.String(length=12), nullable=False),
    sa.Column('ref', sa.String(length=200), nullable=False),
    sa.Column('before', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('after', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['importId'], ['baf_imports.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_baf_import_rows_importId'), 'baf_import_rows', ['importId'], unique=False)
    op.create_table('baf_orders',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('number', sa.String(length=64), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('contactId', sa.UUID(), nullable=True),
    sa.Column('companyId', sa.UUID(), nullable=True),
    sa.Column('total', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('paid', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('state', sa.String(), nullable=False),
    sa.Column('payment', sa.String(), nullable=False),
    sa.Column('method', sa.String(length=12), nullable=True),
    sa.Column('manager', sa.String(), nullable=False),
    sa.Column('deadline', sa.String(length=32), nullable=True),
    sa.Column('open', sa.Boolean(), nullable=False),
    sa.Column('lines', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('search', sa.Text(), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['companyId'], ['client_companies.id'], ),
    sa.ForeignKeyConstraint(['contactId'], ['contacts.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('number', 'day'),
    sa.UniqueConstraint('orderId')
    )
    op.create_index(op.f('ix_baf_orders_at'), 'baf_orders', ['at'], unique=False)
    op.create_index(op.f('ix_baf_orders_companyId'), 'baf_orders', ['companyId'], unique=False)
    op.create_index(op.f('ix_baf_orders_contactId'), 'baf_orders', ['contactId'], unique=False)
    op.create_table('baf_refunds',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('key', sa.String(length=64), nullable=True),
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('method', sa.String(length=12), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('posting', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('returned', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('number')
    )
    op.create_index(op.f('ix_baf_refunds_key'), 'baf_refunds', ['key'], unique=False)
    op.create_index(op.f('ix_baf_refunds_orderId'), 'baf_refunds', ['orderId'], unique=False)
    op.add_column('orders', sa.Column('baf', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True))
    op.add_column('orders', sa.Column('bafPaid', sa.Numeric(precision=12, scale=2), server_default='0', nullable=False))
    op.add_column('receipts', sa.Column('baf', sa.String(length=64), nullable=True))


def downgrade() -> None:
    op.drop_column('receipts', 'baf')
    op.drop_column('orders', 'bafPaid')
    op.drop_column('orders', 'baf')
    op.drop_index(op.f('ix_baf_refunds_orderId'), table_name='baf_refunds')
    op.drop_index(op.f('ix_baf_refunds_key'), table_name='baf_refunds')
    op.drop_table('baf_refunds')
    op.drop_index(op.f('ix_baf_orders_contactId'), table_name='baf_orders')
    op.drop_index(op.f('ix_baf_orders_companyId'), table_name='baf_orders')
    op.drop_index(op.f('ix_baf_orders_at'), table_name='baf_orders')
    op.drop_table('baf_orders')
    op.drop_index(op.f('ix_baf_import_rows_importId'), table_name='baf_import_rows')
    op.drop_table('baf_import_rows')
    op.drop_index(op.f('ix_baf_imports_at'), table_name='baf_imports')
    op.drop_table('baf_imports')
    op.drop_index('ix_baf_links_ref', table_name='baf_links')
    op.drop_table('baf_links')
