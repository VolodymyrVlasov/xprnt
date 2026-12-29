"""Online payment: links of LiqPay and monopay, refunds asked from them; only new tables

Revision ID: c4d8a1b36e27
Revises: b7c2e9f04d15
Create Date: 2026-12-29 23:32:06.134726

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'c4d8a1b36e27'
down_revision: Union[str, None] = 'b7c2e9f04d15'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('payment_links',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('service', sa.String(length=8), nullable=False),
    sa.Column('externalId', sa.String(length=128), nullable=True),
    sa.Column('url', sa.Text(), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('state', sa.String(length=8), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('expiresAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('nextAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('paymentId', sa.UUID(), nullable=True),
    sa.Column('details', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['companyId'], ['own_companies.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.ForeignKeyConstraint(['paymentId'], ['order_payments.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_payment_links_externalId'), 'payment_links', ['externalId'], unique=False)
    op.create_index(op.f('ix_payment_links_nextAt'), 'payment_links', ['nextAt'], unique=False)
    op.create_index(op.f('ix_payment_links_orderId'), 'payment_links', ['orderId'], unique=False)
    op.create_index(op.f('ix_payment_links_paymentId'), 'payment_links', ['paymentId'], unique=False)
    op.create_table('gateway_refunds',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('linkId', sa.UUID(), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('state', sa.String(length=8), nullable=False),
    sa.Column('recorded', sa.Boolean(), nullable=False),
    sa.Column('form', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['linkId'], ['payment_links.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_gateway_refunds_linkId'), 'gateway_refunds', ['linkId'], unique=False)
    op.create_index(op.f('ix_gateway_refunds_orderId'), 'gateway_refunds', ['orderId'], unique=False)
    op.create_index(op.f('ix_gateway_refunds_recorded'), 'gateway_refunds', ['recorded'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_gateway_refunds_recorded'), table_name='gateway_refunds')
    op.drop_index(op.f('ix_gateway_refunds_orderId'), table_name='gateway_refunds')
    op.drop_index(op.f('ix_gateway_refunds_linkId'), table_name='gateway_refunds')
    op.drop_table('gateway_refunds')
    op.drop_index(op.f('ix_payment_links_paymentId'), table_name='payment_links')
    op.drop_index(op.f('ix_payment_links_orderId'), table_name='payment_links')
    op.drop_index(op.f('ix_payment_links_nextAt'), table_name='payment_links')
    op.drop_index(op.f('ix_payment_links_externalId'), table_name='payment_links')
    op.drop_table('payment_links')
