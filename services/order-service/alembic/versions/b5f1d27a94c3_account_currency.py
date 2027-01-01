"""operations of the accounts in a currency

Revision ID: b5f1d27a94c3
Revises: a7d4c9e15b32
Create Date: 2027-01-02

Only adds: every operation loaded before is hryvnia.
"""
import sqlalchemy as sa
from alembic import op

revision = "b5f1d27a94c3"
down_revision = "a7d4c9e15b32"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("bank_operations", sa.Column("currency", sa.String(3), server_default="UAH", nullable=False))
    op.add_column("bank_operations", sa.Column("foreignAmount", sa.Numeric(12, 2), nullable=True))


def downgrade() -> None:
    op.drop_column("bank_operations", "foreignAmount")
    op.drop_column("bank_operations", "currency")
