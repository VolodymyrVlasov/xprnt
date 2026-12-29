"""own companies and the table of rights

Revision ID: c41e9a7b2d63
Revises: b7d21f0c5a10
Create Date: 2026-12-30 00:10:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c41e9a7b2d63"
down_revision: Union[str, None] = "b7d21f0c5a10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "role_rights",
        sa.Column("role", sa.String(16), primary_key=True),
        sa.Column("key", sa.String(32), primary_key=True),
        sa.Column("allowed", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "own_companies",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("form", sa.String(8), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("code", sa.String(10), nullable=True, unique=True),
        sa.Column("vatCode", sa.String(12), nullable=False),
        sa.Column("address", sa.String(), nullable=False),
        sa.Column("director", sa.String(), nullable=False),
        sa.Column("tax", sa.String(16), nullable=False),
        sa.Column("vat", sa.Boolean(), nullable=False),
        sa.Column("retail", sa.Boolean(), nullable=False),
        sa.Column("otherIncome", postgresql.JSON(), nullable=False),
        sa.Column("isDefault", sa.Boolean(), nullable=False),
        sa.Column("accounts", postgresql.JSON(), nullable=False),
        sa.Column("createdAt", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updatedAt", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("own_companies")
    op.drop_table("role_rights")
