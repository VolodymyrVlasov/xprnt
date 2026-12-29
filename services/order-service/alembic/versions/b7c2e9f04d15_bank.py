"""«Банк»: operations of the statements and the orders they pay for; only new tables and empty columns

Revision ID: b7c2e9f04d15
Revises: a3d81f6c2e47
Create Date: 2026-12-29 23:24:58.082015

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'b7c2e9f04d15'
down_revision: Union[str, None] = 'a3d81f6c2e47'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('bank_operations',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('externalId', sa.String(length=128), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('bank', sa.String(length=8), nullable=False),
    sa.Column('account', sa.String(length=64), nullable=False),
    sa.Column('documentNo', sa.String(length=64), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('party', sa.String(), nullable=False),
    sa.Column('partyCode', sa.String(length=32), nullable=True),
    sa.Column('partyIban', sa.String(length=40), nullable=True),
    sa.Column('purpose', sa.Text(), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('kind', sa.String(length=8), nullable=False),
    sa.Column('manual', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('refunds', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('left', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('state', sa.String(length=8), nullable=False),
    sa.Column('byHand', sa.Boolean(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('companyId', 'externalId')
    )
    op.create_index(op.f('ix_bank_operations_at'), 'bank_operations', ['at'], unique=False)
    op.create_index(op.f('ix_bank_operations_state'), 'bank_operations', ['state'], unique=False)
    op.create_table('bank_allocations',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('operationId', sa.UUID(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('number', sa.String(length=32), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('paymentId', sa.UUID(), nullable=False),
    sa.Column('posting', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['operationId'], ['bank_operations.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.ForeignKeyConstraint(['paymentId'], ['order_payments.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_bank_allocations_operationId'), 'bank_allocations', ['operationId'], unique=False)
    op.create_index(op.f('ix_bank_allocations_orderId'), 'bank_allocations', ['orderId'], unique=False)
    op.add_column('order_payments', sa.Column('operationId', sa.UUID(), nullable=True))
    op.add_column('order_payments', sa.Column('confirmedAt', sa.DateTime(timezone=True), nullable=True))
    op.create_foreign_key('order_payments_operationId_fkey', 'order_payments', 'bank_operations', ['operationId'], ['id'])


def downgrade() -> None:
    op.drop_constraint('order_payments_operationId_fkey', 'order_payments', type_='foreignkey')
    op.drop_column('order_payments', 'confirmedAt')
    op.drop_column('order_payments', 'operationId')
    op.drop_index(op.f('ix_bank_allocations_orderId'), table_name='bank_allocations')
    op.drop_index(op.f('ix_bank_allocations_operationId'), table_name='bank_allocations')
    op.drop_table('bank_allocations')
    op.drop_index(op.f('ix_bank_operations_state'), table_name='bank_operations')
    op.drop_index(op.f('ix_bank_operations_at'), table_name='bank_operations')
    op.drop_table('bank_operations')
