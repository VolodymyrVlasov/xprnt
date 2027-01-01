"""«Розподіл коштів»: distributions of the weeks and obligations; only new tables

Revision ID: b2f6c81d4a97
Revises: a7d4c9e15b32
Create Date: 2027-01-02 00:40:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'b2f6c81d4a97'
down_revision: Union[str, None] = 'a7d4c9e15b32'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('fund_distributions',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('input', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('result', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('sentAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_fund_distributions_day'), 'fund_distributions', ['day'], unique=False)
    op.create_table('fund_obligations',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('data', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )


def downgrade() -> None:
    op.drop_table('fund_obligations')
    op.drop_index(op.f('ix_fund_distributions_day'), table_name='fund_distributions')
    op.drop_table('fund_distributions')
