"""orders with their items, history, comments, payments and printed forms; the old goods, cart and orders are removed

Revision ID: f27c4a9d6b10
Revises: e63f0b9a2c18
Create Date: 2026-12-30 01:20:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'f27c4a9d6b10'
down_revision: Union[str, None] = 'e63f0b9a2c18'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD_TABLES = (
    'order_paths', 'orders', 'payments', 'cart_item_products', 'super_orders', 'cart_items', 'gallery',
    'order_numbers', 'deliveries', 'comments', 'cart', 'companies', 'payment_types', 'bank_requisites', 'prices',
    'products', 'categories', 'sizes', 'sellers', 'contracts', 'price_multipliers', 'measurement_units', 'images',
    'document_templates', 'delivery_types', 'company_types', 'addresses',
)
OLD_TYPES = (
    'cart_item_type', 'cart_status', 'comment_entity_type', 'order_source', 'order_status', 'payment_status',
    'super_order_status',
)


def _drop_old() -> None:
    """Володимир, 29.12.2026: the database is empty. If it is not, nothing is deleted and the migration stops."""
    for name in ('orders', 'payments', 'products', 'companies'):
        if op.get_bind().execute(sa.text(f'SELECT count(*) FROM {name}')).scalar():
            raise RuntimeError(f'The old table "{name}" is not empty: save its data before this migration')
    for column in ('companyId', 'commentId', 'contractId'):
        op.drop_column('users', column)
    # one statement, because the tables refer to each other
    op.execute(f"DROP TABLE {', '.join(OLD_TABLES)}")
    for name in OLD_TYPES:
        op.execute(f'DROP TYPE {name}')
    op.execute('DROP SEQUENCE IF EXISTS product_article_seq')


def upgrade() -> None:
    _drop_old()
    op.create_table('order_counters',
    sa.Column('key', sa.String(length=8), nullable=False),
    sa.Column('last', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('key')
    )
    op.create_table('order_views',
    sa.Column('userId', sa.UUID(), nullable=False),
    sa.Column('tabs', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('columns', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.ForeignKeyConstraint(['userId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('userId')
    )
    op.create_table('orders',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('source', sa.String(length=1), nullable=False),
    sa.Column('numberId', sa.Integer(), nullable=False),
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('contactId', sa.UUID(), nullable=True),
    sa.Column('payerId', sa.UUID(), nullable=True),
    sa.Column('contactName', sa.String(), nullable=False),
    sa.Column('payerName', sa.String(), nullable=True),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('productionBranchId', sa.UUID(), nullable=False),
    sa.Column('managerId', sa.UUID(), nullable=True),
    sa.Column('managerName', sa.String(), nullable=True),
    sa.Column('status', sa.String(length=20), nullable=False),
    sa.Column('paymentStatus', sa.String(length=12), nullable=False),
    sa.Column('paymentMethod', sa.String(length=12), nullable=True),
    sa.Column('total', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('discount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('channel', sa.String(length=16), nullable=False),
    sa.Column('urgent', sa.Boolean(), nullable=False),
    sa.Column('delivery', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('summary', sa.Text(), nullable=False),
    sa.Column('finishAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('deadlineHasTime', sa.Boolean(), nullable=False),
    sa.Column('readyAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('doneAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('canceledFrom', sa.String(length=20), nullable=True),
    sa.Column('autoStarted', sa.Boolean(), nullable=False),
    sa.Column('originId', sa.UUID(), nullable=True),
    sa.Column('reprint', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.ForeignKeyConstraint(['contactId'], ['contacts.id'], ),
    sa.ForeignKeyConstraint(['managerId'], ['users.id'], ),
    sa.ForeignKeyConstraint(['originId'], ['orders.id'], ),
    sa.ForeignKeyConstraint(['payerId'], ['client_companies.id'], ),
    sa.ForeignKeyConstraint(['productionBranchId'], ['branches.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('number'),
    sa.UniqueConstraint('source', 'numberId')
    )
    op.create_index(op.f('ix_orders_branchId'), 'orders', ['branchId'], unique=False)
    op.create_index(op.f('ix_orders_contactId'), 'orders', ['contactId'], unique=False)
    op.create_index('ix_orders_createdAt', 'orders', ['createdAt'], unique=False)
    op.create_index(op.f('ix_orders_managerId'), 'orders', ['managerId'], unique=False)
    op.create_index(op.f('ix_orders_originId'), 'orders', ['originId'], unique=False)
    op.create_index(op.f('ix_orders_payerId'), 'orders', ['payerId'], unique=False)
    op.create_index(op.f('ix_orders_productionBranchId'), 'orders', ['productionBranchId'], unique=False)
    op.create_index(op.f('ix_orders_status'), 'orders', ['status'], unique=False)
    op.create_table('issued_forms',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('kind', sa.String(length=16), nullable=False),
    sa.Column('number', sa.String(length=32), nullable=False),
    sa.Column('date', sa.Date(), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('state', sa.String(length=64), nullable=False),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('orderId', 'kind', 'number')
    )
    op.create_table('order_comments',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('authorId', sa.UUID(), nullable=True),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('role', sa.String(length=32), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('file', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('system', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['authorId'], ['users.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_order_comments_orderId'), 'order_comments', ['orderId'], unique=False)
    op.create_table('order_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('authorId', sa.UUID(), nullable=True),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('role', sa.String(length=32), nullable=False),
    sa.Column('group', sa.String(length=16), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('data', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['authorId'], ['users.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_order_events_orderId'), 'order_events', ['orderId'], unique=False)
    op.create_table('order_items',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('params', sa.Text(), nullable=False),
    sa.Column('qty', sa.Integer(), nullable=False),
    sa.Column('unit', sa.String(length=16), nullable=False),
    sa.Column('price', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('discount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('minutes', sa.Integer(), nullable=False),
    sa.Column('layoutOk', sa.Boolean(), nullable=False),
    sa.Column('preflightOk', sa.Boolean(), nullable=False),
    sa.Column('imposeOk', sa.Boolean(), nullable=False),
    sa.Column('ready', sa.Boolean(), nullable=False),
    sa.Column('productId', sa.String(length=64), nullable=True),
    sa.Column('materials', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('consumption', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('work', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('files', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('config', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_order_items_orderId'), 'order_items', ['orderId'], unique=False)
    op.create_table('order_payments',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('key', sa.String(length=64), nullable=True),
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('method', sa.String(length=12), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('externalId', sa.String(length=128), nullable=True),
    sa.Column('posting', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('canceled', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('key'),
    sa.UniqueConstraint('number')
    )
    op.create_index(op.f('ix_order_payments_companyId'), 'order_payments', ['companyId'], unique=False)
    op.create_index(op.f('ix_order_payments_orderId'), 'order_payments', ['orderId'], unique=False)
    op.bulk_insert(
        sa.table('order_counters', sa.column('key', sa.String), sa.column('last', sa.Integer)),
        [{'key': 'W', 'last': 0}, {'key': 'O', 'last': 0}, {'key': 'НР', 'last': 0}],
    )


def downgrade() -> None:
    raise RuntimeError('The old tables of goods and orders are gone: restore the database from a backup')
