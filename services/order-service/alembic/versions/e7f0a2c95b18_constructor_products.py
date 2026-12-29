"""products of the constructor and their history

Revision ID: e7f0a2c95b18
Revises: f27c4a9d6b10
Create Date: 2026-12-29 22:32:30.945349

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'e7f0a2c95b18'
down_revision: Union[str, None] = 'f27c4a9d6b10'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('constructor_products',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('nameKey', sa.String(), nullable=False),
    sa.Column('categoryId', sa.String(length=64), nullable=False),
    sa.Column('templateKey', sa.String(length=16), nullable=False),
    sa.Column('description', sa.Text(), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('imageId', sa.UUID(), nullable=True),
    sa.Column('icon', sa.String(length=64), nullable=True),
    sa.Column('params', sa.JSON(), nullable=False),
    sa.Column('calculation', sa.JSON(), nullable=False),
    sa.Column('tech', sa.JSON(), nullable=False),
    sa.Column('view', sa.JSON(), nullable=False),
    sa.Column('updatedBy', sa.String(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['imageId'], ['stored_files.id']),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('categoryId', 'nameKey', name='uq_constructor_products_category_name')
    )
    op.create_table('constructor_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('productId', sa.UUID(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('text', sa.String(), nullable=False),
    sa.Column('changes', sa.JSON(), nullable=False),
    sa.ForeignKeyConstraint(['productId'], ['constructor_products.id']),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_constructor_events_productId'), 'constructor_events', ['productId'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_constructor_events_productId'), table_name='constructor_events')
    op.drop_table('constructor_events')
    op.drop_table('constructor_products')
