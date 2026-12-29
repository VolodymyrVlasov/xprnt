"""nomenclature and equipment

Revision ID: d52b8c3e7f14
Revises: c41e9a7b2d63
Create Date: 2026-12-29 22:00:23.505639

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'd52b8c3e7f14'
down_revision: Union[str, None] = 'c41e9a7b2d63'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('dictionary_rows',
    sa.Column('id', sa.String(length=64), nullable=False),
    sa.Column('dictionary', sa.String(length=32), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_dictionary_rows_dictionary'), 'dictionary_rows', ['dictionary'], unique=False)
    op.create_table('equipment_folders',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('parentId', sa.UUID(), nullable=True),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['parentId'], ['equipment_folders.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('exchange_rates',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('eur', sa.Float(), nullable=False),
    sa.Column('usd', sa.Float(), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('nom_nodes',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('parentId', sa.UUID(), nullable=True),
    sa.Column('kind', sa.String(length=8), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('description', sa.Text(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['parentId'], ['nom_nodes.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('rate_rules',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('mode', sa.String(length=8), nullable=False),
    sa.Column('reservePct', sa.Float(), nullable=False),
    sa.Column('nbuDate', sa.Date(), nullable=True),
    sa.Column('nbuEur', sa.Float(), nullable=True),
    sa.Column('nbuUsd', sa.Float(), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('nom_groups',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('unit', sa.String(length=8), nullable=False),
    sa.Column('tierVersions', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('finishing', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('roll', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('dryHours', sa.Float(), nullable=False),
    sa.Column('options', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('attributes', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('swatches', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('sides', sa.Integer(), nullable=True),
    sa.Column('service', sa.Boolean(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['id'], ['nom_nodes.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('nom_items',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('groupId', sa.UUID(), nullable=False),
    sa.Column('supplierId', sa.String(length=64), nullable=True),
    sa.Column('article', sa.String(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('shortName', sa.String(), nullable=False),
    sa.Column('carrier', sa.String(length=8), nullable=False),
    sa.Column('cost', sa.Numeric(precision=14, scale=6, asdecimal=False), nullable=False),
    sa.Column('currency', sa.String(length=3), nullable=False),
    sa.Column('tiers', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('finishing', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('roll', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('dryHours', sa.Float(), nullable=True),
    sa.Column('sizes', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('rollWidths', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('underOrder', sa.Boolean(), nullable=False),
    sa.Column('thickness', sa.Float(), nullable=True),
    sa.Column('attributes', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('cup', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('customerOwned', sa.Boolean(), nullable=False),
    sa.Column('bafCode', sa.String(length=64), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['groupId'], ['nom_groups.id'], ),
    sa.ForeignKeyConstraint(['supplierId'], ['dictionary_rows.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_nom_items_groupId'), 'nom_items', ['groupId'], unique=False)
    op.create_table('nom_prices',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('itemId', sa.Integer(), nullable=False),
    sa.Column('from', sa.Date(), nullable=False),
    sa.Column('cost', sa.Numeric(precision=14, scale=6, asdecimal=False), nullable=False),
    sa.Column('currency', sa.String(length=3), nullable=False),
    sa.Column('costUah', sa.Float(), nullable=False),
    sa.Column('prices', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['itemId'], ['nom_items.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('itemId', 'from', name='uq_nom_prices_item_from')
    )
    op.create_table('stored_files',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('type', sa.String(length=128), nullable=False),
    sa.Column('size', sa.BigInteger(), nullable=False),
    sa.Column('userId', sa.UUID(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['userId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('equipment',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('shortName', sa.String(length=10), nullable=False),
    sa.Column('description', sa.Text(), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('folderId', sa.UUID(), nullable=True),
    sa.Column('imageId', sa.UUID(), nullable=True),
    sa.Column('icon', sa.String(length=64), nullable=True),
    sa.Column('carrier', sa.String(length=8), nullable=False),
    sa.Column('minW', sa.Float(), nullable=True),
    sa.Column('minH', sa.Float(), nullable=True),
    sa.Column('maxW', sa.Float(), nullable=True),
    sa.Column('maxH', sa.Float(), nullable=True),
    sa.Column('rollMinW', sa.Float(), nullable=True),
    sa.Column('rollMaxW', sa.Float(), nullable=True),
    sa.Column('margins', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('lengthUnits', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('unit', sa.String(), nullable=False),
    sa.Column('amortCost', sa.Numeric(precision=14, scale=6, asdecimal=False), nullable=True),
    sa.Column('amortCurrency', sa.String(length=3), nullable=False),
    sa.Column('amortUnits', sa.Float(), nullable=True),
    sa.Column('options', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('trainingMaterials', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['folderId'], ['equipment_folders.id'], ),
    sa.ForeignKeyConstraint(['imageId'], ['stored_files.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('equipment_events',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('equipmentId', sa.UUID(), nullable=False),
    sa.Column('type', sa.String(length=16), nullable=False),
    sa.Column('comment', sa.Text(), nullable=False),
    sa.Column('photos', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('repairCost', sa.Numeric(precision=14, scale=6, asdecimal=False), nullable=True),
    sa.Column('currency', sa.String(length=3), nullable=True),
    sa.Column('repairCostUah', sa.Numeric(precision=14, scale=6, asdecimal=False), nullable=True),
    sa.Column('orderId', sa.String(length=64), nullable=True),
    sa.Column('orderItemId', sa.String(length=64), nullable=True),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.ForeignKeyConstraint(['equipmentId'], ['equipment.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_equipment_events_equipmentId'), 'equipment_events', ['equipmentId'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_equipment_events_equipmentId'), table_name='equipment_events')
    op.drop_table('equipment_events')
    op.drop_table('equipment')
    op.drop_table('stored_files')
    op.drop_table('nom_prices')
    op.drop_index(op.f('ix_nom_items_groupId'), table_name='nom_items')
    op.drop_table('nom_items')
    op.drop_table('nom_groups')
    op.drop_table('rate_rules')
    op.drop_table('nom_nodes')
    op.drop_table('exchange_rates')
    op.drop_table('equipment_folders')
    op.drop_index(op.f('ix_dictionary_rows_dictionary'), table_name='dictionary_rows')
    op.drop_table('dictionary_rows')
