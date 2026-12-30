"""«Договори», the public offer and «Зведені замовлення»; only new tables and empty columns

Revision ID: a7e4c2f19d63
Revises: f1b6d3a80c94
Create Date: 2026-12-30 02:57:28.173880

Nothing entered before changes. The templates of the texts are written by the seeds at the start of the service.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'a7e4c2f19d63'
down_revision: Union[str, None] = 'f1b6d3a80c94'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('contract_templates',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('kind', sa.String(length=8), nullable=False),
    sa.Column('name', sa.String(length=200), nullable=False),
    sa.Column('title', sa.String(), nullable=False),
    sa.Column('sections', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('name')
    )
    op.create_table('offer_versions',
    sa.Column('version', sa.Integer(), autoincrement=False, nullable=False),
    sa.Column('from', sa.Date(), nullable=False),
    sa.Column('title', sa.String(), nullable=False),
    sa.Column('sections', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('sheet', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('publishedBy', sa.String(), nullable=False),
    sa.Column('publishedAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('reviewedBy', sa.String(), nullable=False),
    sa.PrimaryKeyConstraint('version'),
    sa.UniqueConstraint('from')
    )
    op.create_table('contracts',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('date', sa.Date(), nullable=False),
    sa.Column('payerId', sa.UUID(), nullable=True),
    sa.Column('contactId', sa.UUID(), nullable=True),
    sa.Column('buyerName', sa.String(), nullable=False),
    sa.Column('signer', sa.String(length=200), nullable=False),
    sa.Column('sellerId', sa.UUID(), nullable=False),
    sa.Column('templateId', sa.String(length=36), nullable=False),
    sa.Column('prolong', sa.Boolean(), nullable=False),
    sa.Column('sections', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('end', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('files', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('managerName', sa.String(), nullable=False),
    sa.Column('state', sa.String(length=8), nullable=False),
    sa.Column('sent', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('signedAt', sa.Date(), nullable=True),
    sa.Column('scan', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('frozen', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('terms', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('("payerId" IS NULL) <> ("contactId" IS NULL)', name='ck_contracts_buyer'),
    sa.ForeignKeyConstraint(['contactId'], ['contacts.id'], ),
    sa.ForeignKeyConstraint(['payerId'], ['client_companies.id'], ),
    sa.ForeignKeyConstraint(['sellerId'], ['own_companies.id'], ),
    sa.ForeignKeyConstraint(['templateId'], ['contract_templates.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('number')
    )
    op.create_index(op.f('ix_contracts_contactId'), 'contracts', ['contactId'], unique=False)
    op.create_index(op.f('ix_contracts_payerId'), 'contracts', ['payerId'], unique=False)
    op.create_table('super_orders',
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('payerId', sa.UUID(), nullable=True),
    sa.Column('contactId', sa.UUID(), nullable=True),
    sa.Column('payerName', sa.String(), nullable=False),
    sa.Column('title', sa.String(length=300), nullable=True),
    sa.Column('managerName', sa.String(), nullable=False),
    sa.Column('rule', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('invoiceNumber', sa.String(length=16), nullable=True),
    sa.Column('invoice', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('("payerId" IS NULL) <> ("contactId" IS NULL)', name='ck_super_orders_payer'),
    sa.ForeignKeyConstraint(['contactId'], ['contacts.id'], ),
    sa.ForeignKeyConstraint(['payerId'], ['client_companies.id'], ),
    sa.PrimaryKeyConstraint('number'),
    sa.UniqueConstraint('invoiceNumber')
    )
    op.create_index(op.f('ix_super_orders_contactId'), 'super_orders', ['contactId'], unique=False)
    op.create_index(op.f('ix_super_orders_payerId'), 'super_orders', ['payerId'], unique=False)
    op.create_table('contract_addenda',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('contractId', sa.UUID(), nullable=False),
    sa.Column('number', sa.Integer(), nullable=False),
    sa.Column('date', sa.Date(), nullable=False),
    sa.Column('from', sa.Date(), nullable=False),
    sa.Column('state', sa.String(length=8), nullable=False),
    sa.Column('sent', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('signedAt', sa.Date(), nullable=True),
    sa.Column('scan', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('frozen', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('terms', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['contractId'], ['contracts.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('contractId', 'number')
    )
    op.create_table('contract_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('contractId', sa.UUID(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('sub', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['contractId'], ['contracts.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_contract_events_contractId'), 'contract_events', ['contractId'], unique=False)
    op.create_table('super_order_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('superOrder', sa.String(length=16), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('sub', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['superOrder'], ['super_orders.number'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_super_order_events_superOrder'), 'super_order_events', ['superOrder'], unique=False)
    op.create_table('super_order_payments',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('key', sa.String(length=64), nullable=True),
    sa.Column('number', sa.String(length=16), nullable=False),
    sa.Column('superOrder', sa.String(length=16), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('method', sa.String(length=12), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('posting', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('canceled', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('operationId', sa.UUID(), nullable=True),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.ForeignKeyConstraint(['operationId'], ['bank_operations.id'], ),
    sa.ForeignKeyConstraint(['superOrder'], ['super_orders.number'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('key'),
    sa.UniqueConstraint('number')
    )
    op.create_index(op.f('ix_super_order_payments_superOrder'), 'super_order_payments', ['superOrder'], unique=False)
    op.add_column('bank_allocations', sa.Column('superOrder', sa.String(length=16), nullable=True))
    op.add_column('bank_allocations', sa.Column('superPaymentId', sa.UUID(), nullable=True))
    op.alter_column('bank_allocations', 'orderId', existing_type=sa.UUID(), nullable=True)
    op.alter_column('bank_allocations', 'paymentId', existing_type=sa.UUID(), nullable=True)
    op.create_index(op.f('ix_bank_allocations_superOrder'), 'bank_allocations', ['superOrder'], unique=False)
    op.create_foreign_key('bank_allocations_superOrder_fkey', 'bank_allocations', 'super_orders', ['superOrder'], ['number'])
    op.create_foreign_key('bank_allocations_superPaymentId_fkey', 'bank_allocations', 'super_order_payments', ['superPaymentId'], ['id'])
    op.add_column('issued_forms', sa.Column('superOrder', sa.String(length=16), nullable=True))
    op.alter_column('issued_forms', 'orderId', existing_type=sa.UUID(), nullable=True)
    op.create_index(op.f('ix_issued_forms_superOrder'), 'issued_forms', ['superOrder'], unique=False)
    op.create_unique_constraint('issued_forms_superOrder_kind_number_key', 'issued_forms', ['superOrder', 'kind', 'number'])
    op.create_foreign_key('issued_forms_superOrder_fkey', 'issued_forms', 'super_orders', ['superOrder'], ['number'], ondelete='CASCADE')
    op.add_column('order_payments', sa.Column('superPaymentId', sa.UUID(), nullable=True))
    op.create_index(op.f('ix_order_payments_superPaymentId'), 'order_payments', ['superPaymentId'], unique=False)
    op.create_foreign_key('order_payments_superPaymentId_fkey', 'order_payments', 'super_order_payments', ['superPaymentId'], ['id'])
    op.add_column('orders', sa.Column('superOrder', sa.String(length=16), nullable=True))
    op.create_index(op.f('ix_orders_superOrder'), 'orders', ['superOrder'], unique=False)
    op.create_foreign_key('orders_superOrder_fkey', 'orders', 'super_orders', ['superOrder'], ['number'])


def downgrade() -> None:
    for table in ('contracts', 'super_orders'):
        if op.get_bind().execute(sa.text(f'SELECT 1 FROM {table} LIMIT 1')).first():
            raise RuntimeError(f'{table} is not empty: going back would delete contracts or super-orders')
    op.drop_constraint('orders_superOrder_fkey', 'orders', type_='foreignkey')
    op.drop_index(op.f('ix_orders_superOrder'), table_name='orders')
    op.drop_column('orders', 'superOrder')
    op.drop_constraint('order_payments_superPaymentId_fkey', 'order_payments', type_='foreignkey')
    op.drop_index(op.f('ix_order_payments_superPaymentId'), table_name='order_payments')
    op.drop_column('order_payments', 'superPaymentId')
    op.drop_constraint('issued_forms_superOrder_fkey', 'issued_forms', type_='foreignkey')
    op.drop_constraint('issued_forms_superOrder_kind_number_key', 'issued_forms', type_='unique')
    op.drop_index(op.f('ix_issued_forms_superOrder'), table_name='issued_forms')
    op.alter_column('issued_forms', 'orderId', existing_type=sa.UUID(), nullable=False)
    op.drop_column('issued_forms', 'superOrder')
    op.drop_constraint('bank_allocations_superPaymentId_fkey', 'bank_allocations', type_='foreignkey')
    op.drop_constraint('bank_allocations_superOrder_fkey', 'bank_allocations', type_='foreignkey')
    op.drop_index(op.f('ix_bank_allocations_superOrder'), table_name='bank_allocations')
    op.alter_column('bank_allocations', 'paymentId', existing_type=sa.UUID(), nullable=False)
    op.alter_column('bank_allocations', 'orderId', existing_type=sa.UUID(), nullable=False)
    op.drop_column('bank_allocations', 'superPaymentId')
    op.drop_column('bank_allocations', 'superOrder')
    op.drop_index(op.f('ix_super_order_payments_superOrder'), table_name='super_order_payments')
    op.drop_table('super_order_payments')
    op.drop_index(op.f('ix_super_order_events_superOrder'), table_name='super_order_events')
    op.drop_table('super_order_events')
    op.drop_index(op.f('ix_contract_events_contractId'), table_name='contract_events')
    op.drop_table('contract_events')
    op.drop_table('contract_addenda')
    op.drop_index(op.f('ix_super_orders_payerId'), table_name='super_orders')
    op.drop_index(op.f('ix_super_orders_contactId'), table_name='super_orders')
    op.drop_table('super_orders')
    op.drop_index(op.f('ix_contracts_payerId'), table_name='contracts')
    op.drop_index(op.f('ix_contracts_contactId'), table_name='contracts')
    op.drop_table('contracts')
    op.drop_table('offer_versions')
    op.drop_table('contract_templates')
