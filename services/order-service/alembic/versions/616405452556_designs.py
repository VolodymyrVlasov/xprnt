"""Product Designer and «Лекала»: files, designs, templates of shirts; only new tables

Revision ID: 616405452556
Revises: a7e4c2f19d63
Create Date: 2026-12-30 03:09:33.312273

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '616405452556'
down_revision: Union[str, None] = 'a7e4c2f19d63'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('designs',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('userId', sa.UUID(), nullable=True),
    sa.Column('sides', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('edges', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('sold', sa.Boolean(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['userId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_designs_userId'), 'designs', ['userId'], unique=False)
    op.create_table('garment_templates',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('name', sa.String(length=300), nullable=False),
    sa.Column('groupId', sa.UUID(), nullable=False),
    sa.Column('attributes', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('neck', sa.String(length=8), nullable=False),
    sa.Column('fit', sa.String(length=8), nullable=False),
    sa.Column('sizes', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('photos', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('points', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('updatedBy', sa.String(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['groupId'], ['nom_groups.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('name')
    )
    op.create_index(op.f('ix_garment_templates_groupId'), 'garment_templates', ['groupId'], unique=False)
    op.create_table('design_files',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('originalId', sa.UUID(), nullable=False),
    sa.Column('previewId', sa.UUID(), nullable=False),
    sa.Column('sourceId', sa.UUID(), nullable=True),
    sa.Column('madeBy', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('userId', sa.UUID(), nullable=True),
    sa.Column('format', sa.String(length=8), nullable=False),
    sa.Column('pxW', sa.Integer(), nullable=True),
    sa.Column('pxH', sa.Integer(), nullable=True),
    sa.Column('wMm', sa.Float(), nullable=True),
    sa.Column('hMm', sa.Float(), nullable=True),
    sa.Column('facts', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['originalId'], ['stored_files.id'], ),
    sa.ForeignKeyConstraint(['previewId'], ['stored_files.id'], ),
    sa.ForeignKeyConstraint(['sourceId'], ['design_files.id'], ),
    sa.ForeignKeyConstraint(['userId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_design_files_previewId'), 'design_files', ['previewId'], unique=False)
    op.create_index(op.f('ix_design_files_sourceId'), 'design_files', ['sourceId'], unique=False)
    op.create_index(op.f('ix_design_files_userId'), 'design_files', ['userId'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_design_files_userId'), table_name='design_files')
    op.drop_index(op.f('ix_design_files_sourceId'), table_name='design_files')
    op.drop_index(op.f('ix_design_files_previewId'), table_name='design_files')
    op.drop_table('design_files')
    op.drop_index(op.f('ix_garment_templates_groupId'), table_name='garment_templates')
    op.drop_table('garment_templates')
    op.drop_index(op.f('ix_designs_userId'), table_name='designs')
    op.drop_table('designs')
