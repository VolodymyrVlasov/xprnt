"""Description of a position of the nomenclature: a new column, empty for what is already there

Revision ID: d4b9e2a7c513
Revises: c3f8a5d16e42
Create Date: 2026-12-30 18:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'd4b9e2a7c513'
down_revision: Union[str, None] = 'c3f8a5d16e42'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('nom_items', sa.Column('description', sa.Text(), server_default='', nullable=False))


def downgrade() -> None:
    op.drop_column('nom_items', 'description')
