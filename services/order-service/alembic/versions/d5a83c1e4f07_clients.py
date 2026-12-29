"""contacts and companies of clients, their links, the journal of changes, saved tabs

Revision ID: d5a83c1e4f07
Revises: d52b8c3e7f14
Create Date: 2026-12-30 00:20:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'd5a83c1e4f07'
down_revision: Union[str, None] = 'd52b8c3e7f14'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('client_companies',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('fullName', sa.String(), nullable=False),
    sa.Column('code', sa.String(length=10), nullable=True),
    sa.Column('address', sa.String(), nullable=False),
    sa.Column('email', sa.String(), nullable=True),
    sa.Column('phone', sa.String(), nullable=True),
    sa.Column('iban', sa.String(length=34), nullable=True),
    sa.Column('vat', sa.Boolean(), nullable=True),
    sa.Column('tax', sa.String(length=16), nullable=True),
    sa.Column('edo', sa.Boolean(), nullable=False),
    sa.Column('source', sa.String(), nullable=True),
    sa.Column('managerId', sa.UUID(), nullable=True),
    sa.Column('duplicateOfId', sa.UUID(), nullable=True),
    sa.Column('mergedIntoId', sa.UUID(), nullable=True),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('nameKey', sa.String(), nullable=False),
    sa.Column('search', sa.Text(), nullable=False),
    sa.Column('addresses', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['duplicateOfId'], ['client_companies.id'], ),
    sa.ForeignKeyConstraint(['managerId'], ['users.id'], ),
    sa.ForeignKeyConstraint(['mergedIntoId'], ['client_companies.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_client_companies_code'), 'client_companies', ['code'], unique=False)
    op.create_index(op.f('ix_client_companies_duplicateOfId'), 'client_companies', ['duplicateOfId'], unique=False)
    op.create_index(op.f('ix_client_companies_mergedIntoId'), 'client_companies', ['mergedIntoId'], unique=False)
    op.create_index(op.f('ix_client_companies_nameKey'), 'client_companies', ['nameKey'], unique=False)
    op.create_table('client_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('clientId', sa.UUID(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('authorId', sa.UUID(), nullable=True),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('text', sa.String(), nullable=False),
    sa.Column('details', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['authorId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_client_events_clientId'), 'client_events', ['clientId'], unique=False)
    op.create_table('client_tabs',
    sa.Column('userId', sa.UUID(), nullable=False),
    sa.Column('tabs', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['userId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('userId')
    )
    op.create_table('contacts',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('managerId', sa.UUID(), nullable=True),
    sa.Column('duplicateOfId', sa.UUID(), nullable=True),
    sa.Column('mergedIntoId', sa.UUID(), nullable=True),
    sa.Column('name', sa.String(), nullable=False),
    sa.Column('nameKey', sa.String(), nullable=False),
    sa.Column('search', sa.Text(), nullable=False),
    sa.Column('addresses', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['duplicateOfId'], ['contacts.id'], ),
    sa.ForeignKeyConstraint(['managerId'], ['users.id'], ),
    sa.ForeignKeyConstraint(['mergedIntoId'], ['contacts.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_contacts_duplicateOfId'), 'contacts', ['duplicateOfId'], unique=False)
    op.create_index(op.f('ix_contacts_mergedIntoId'), 'contacts', ['mergedIntoId'], unique=False)
    op.create_index(op.f('ix_contacts_nameKey'), 'contacts', ['nameKey'], unique=False)
    op.create_table('company_members',
    sa.Column('contactId', sa.UUID(), nullable=False),
    sa.Column('companyId', sa.UUID(), nullable=False),
    sa.Column('role', sa.String(), nullable=False),
    sa.Column('isMain', sa.Boolean(), nullable=False),
    sa.Column('isMainContact', sa.Boolean(), nullable=False),
    sa.Column('since', sa.Date(), nullable=False),
    sa.Column('until', sa.Date(), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['companyId'], ['client_companies.id'], ),
    sa.ForeignKeyConstraint(['contactId'], ['contacts.id'], ),
    sa.PrimaryKeyConstraint('contactId', 'companyId')
    )
    op.create_index(op.f('ix_company_members_companyId'), 'company_members', ['companyId'], unique=False)
    op.create_table('contact_points',
    sa.Column('contactId', sa.UUID(), nullable=False),
    sa.Column('kind', sa.String(length=16), nullable=False),
    sa.Column('value', sa.String(), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['contactId'], ['contacts.id'], ),
    sa.PrimaryKeyConstraint('contactId', 'kind', 'value')
    )
    op.create_index(op.f('ix_contact_points_value'), 'contact_points', ['value'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_contact_points_value'), table_name='contact_points')
    op.drop_table('contact_points')
    op.drop_index(op.f('ix_company_members_companyId'), table_name='company_members')
    op.drop_table('company_members')
    op.drop_index(op.f('ix_contacts_nameKey'), table_name='contacts')
    op.drop_index(op.f('ix_contacts_mergedIntoId'), table_name='contacts')
    op.drop_index(op.f('ix_contacts_duplicateOfId'), table_name='contacts')
    op.drop_table('contacts')
    op.drop_table('client_tabs')
    op.drop_index(op.f('ix_client_events_clientId'), table_name='client_events')
    op.drop_table('client_events')
    op.drop_index(op.f('ix_client_companies_nameKey'), table_name='client_companies')
    op.drop_index(op.f('ix_client_companies_mergedIntoId'), table_name='client_companies')
    op.drop_index(op.f('ix_client_companies_duplicateOfId'), table_name='client_companies')
    op.drop_index(op.f('ix_client_companies_code'), table_name='client_companies')
    op.drop_table('client_companies')
