"""«План доходу» of a month and the dashboard of a person; only new tables

Revision ID: a4c7e2b95d38
Revises: f1b6d3a80c94
Create Date: 2026-12-30 05:20:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a4c7e2b95d38'
down_revision: Union[str, None] = 'f1b6d3a80c94'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('dashboard_views',
    sa.Column('userId', sa.UUID(), nullable=False),
    sa.Column('widgets', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['userId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('userId')
    )
    op.create_table('revenue_plans',
    sa.Column('month', sa.String(length=7), nullable=False),
    sa.Column('branch', sa.String(length=36), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column('distribution', sa.String(length=8), nullable=False),
    sa.Column('history', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('month', 'branch')
    )


def downgrade() -> None:
    op.drop_table('revenue_plans')
    op.drop_table('dashboard_views')
