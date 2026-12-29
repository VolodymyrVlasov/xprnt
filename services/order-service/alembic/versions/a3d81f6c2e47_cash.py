"""«Каса»: connections of the companies, shifts and receipts of their registers, returned money

Revision ID: a3d81f6c2e47
Revises: a9d3e5f71c26
Create Date: 2026-12-29 23:12:32.921300

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'a3d81f6c2e47'
down_revision: Union[str, None] = 'a9d3e5f71c26'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('cash_shifts',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('number', sa.Integer(), nullable=False),
    sa.Column('openedAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('closedAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('closed', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('drawer', sa.Numeric(precision=12, scale=2), nullable=True),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_cash_shifts_closedAt'), 'cash_shifts', ['closedAt'], unique=False)
    op.create_index('uq_cash_shifts_open', 'cash_shifts', ['companyId', 'branchId'], unique=True, postgresql_where=sa.text('"closedAt" IS NULL'), sqlite_where=sa.text('"closedAt" IS NULL'))
    op.create_table('money_connections',
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('service', sa.String(length=8), nullable=False),
    sa.Column('branch', sa.String(length=36), nullable=False),
    sa.Column('name', sa.String(length=64), nullable=False),
    sa.Column('test', sa.Boolean(), nullable=False),
    sa.Column('account', sa.String(length=8), nullable=True),
    sa.Column('since', sa.Date(), nullable=True),
    sa.Column('error', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('info', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('drawer', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('askedAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.PrimaryKeyConstraint('companyId', 'service', 'branch')
    )
    op.create_table('receipts',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('key', sa.String(length=64), nullable=True),
    sa.Column('tag', sa.String(length=64), nullable=False),
    sa.Column('number', sa.String(length=64), nullable=True),
    sa.Column('kind', sa.String(length=8), nullable=False),
    sa.Column('state', sa.String(length=8), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('shiftId', sa.UUID(), nullable=True),
    sa.Column('orderId', sa.UUID(), nullable=True),
    sa.Column('sourceId', sa.UUID(), nullable=True),
    sa.Column('method', sa.String(length=12), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('lines', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('returned', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('comment', sa.Text(), nullable=False),
    sa.Column('posting', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('manual', sa.Boolean(), nullable=False),
    sa.Column('outside', sa.Boolean(), nullable=False),
    sa.Column('error', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('attempts', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('uncertain', sa.Boolean(), nullable=False),
    sa.Column('retryAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('send', sa.Boolean(), nullable=False),
    sa.Column('sentAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.ForeignKeyConstraint(['shiftId'], ['cash_shifts.id'], ),
    sa.ForeignKeyConstraint(['sourceId'], ['receipts.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('number'),
    sa.UniqueConstraint('tag')
    )
    op.create_index(op.f('ix_receipts_at'), 'receipts', ['at'], unique=False)
    op.create_index(op.f('ix_receipts_key'), 'receipts', ['key'], unique=False)
    op.create_index(op.f('ix_receipts_orderId'), 'receipts', ['orderId'], unique=False)
    op.create_index(op.f('ix_receipts_retryAt'), 'receipts', ['retryAt'], unique=False)
    op.create_index(op.f('ix_receipts_shiftId'), 'receipts', ['shiftId'], unique=False)
    op.create_index(op.f('ix_receipts_sourceId'), 'receipts', ['sourceId'], unique=False)
    op.create_index(op.f('ix_receipts_state'), 'receipts', ['state'], unique=False)
    op.create_table('payment_refunds',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('paymentId', sa.UUID(), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('posting', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['paymentId'], ['order_payments.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('number')
    )
    op.create_index(op.f('ix_payment_refunds_paymentId'), 'payment_refunds', ['paymentId'], unique=False)
    op.bulk_insert(
        sa.table('order_counters', sa.column('key', sa.String), sa.column('last', sa.Integer)),
        [{'key': 'ПП', 'last': 0}],
    )


def downgrade() -> None:
    op.execute("DELETE FROM order_counters WHERE key = 'ПП'")
    op.drop_index(op.f('ix_payment_refunds_paymentId'), table_name='payment_refunds')
    op.drop_table('payment_refunds')
    op.drop_index(op.f('ix_receipts_state'), table_name='receipts')
    op.drop_index(op.f('ix_receipts_sourceId'), table_name='receipts')
    op.drop_index(op.f('ix_receipts_shiftId'), table_name='receipts')
    op.drop_index(op.f('ix_receipts_retryAt'), table_name='receipts')
    op.drop_index(op.f('ix_receipts_orderId'), table_name='receipts')
    op.drop_index(op.f('ix_receipts_key'), table_name='receipts')
    op.drop_index(op.f('ix_receipts_at'), table_name='receipts')
    op.drop_table('receipts')
    op.drop_table('money_connections')
    op.drop_index('uq_cash_shifts_open', table_name='cash_shifts', postgresql_where=sa.text('"closedAt" IS NULL'), sqlite_where=sa.text('"closedAt" IS NULL'))
    op.drop_index(op.f('ix_cash_shifts_closedAt'), table_name='cash_shifts')
    op.drop_table('cash_shifts')
