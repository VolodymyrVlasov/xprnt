"""waybills of Nova Poshta; only a new table, nothing that is stored changes

Revision ID: b4e8d2a61f35
Revises: c4d8a1b36e27
Create Date: 2026-12-30 03:10:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'b4e8d2a61f35'
down_revision: Union[str, None] = 'c4d8a1b36e27'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'shipments',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('orderId', postgresql.UUID(as_uuid=True), sa.ForeignKey('orders.id'), nullable=False, unique=True),
        sa.Column('ttn', sa.String(20), nullable=False, unique=True),
        sa.Column('ref', sa.String(64), nullable=False),
        sa.Column('companyId', postgresql.UUID(as_uuid=True), sa.ForeignKey('own_companies.id'), nullable=False),
        sa.Column('senderName', sa.String(), nullable=False),
        sa.Column('data', postgresql.JSON(), nullable=False),
        sa.Column('cost', sa.Numeric(12, 2), nullable=False),
        sa.Column('eta', sa.Date(), nullable=True),
        sa.Column('state', sa.String(12), nullable=False),
        sa.Column('track', sa.String(), nullable=True),
        sa.Column('trackAt', sa.DateTime(timezone=True), nullable=True),
        sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_shipments_state', 'shipments', ['state'])


def downgrade() -> None:
    op.drop_table('shipments')
