"""One card with several roles: links of employees and suppliers with the cards, several access rights, work handed over

Only new columns. The cards themselves for the employees and suppliers already entered are made by the server at its
start (services/people.py::make_missing_cards): nothing is joined, a card like another one gets the mark of a duplicate.

Revision ID: a7d4c9e15b32
Revises: d4b9e2a7c513
Create Date: 2026-12-31 02:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'a7d4c9e15b32'
down_revision: Union[str, None] = 'd4b9e2a7c513'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)
LINKS = (
    ('employees', 'contactId', 'contacts'),
    ('dictionary_rows', 'contactId', 'contacts'),
    ('dictionary_rows', 'companyId', 'client_companies'),
)


def upgrade() -> None:
    op.add_column('users', sa.Column('extraRoles', postgresql.JSON(astext_type=sa.Text()), server_default='[]', nullable=False))
    for table in ('contacts', 'client_companies'):
        op.add_column(table, sa.Column('isClient', sa.Boolean(), server_default='true', nullable=False))
    for table, column, target in LINKS:
        op.add_column(table, sa.Column(column, UUID, nullable=True))
        op.create_foreign_key(f'{table}_{column}_fkey', table, target, [column], ['id'])
        op.create_unique_constraint(f'{table}_{column}_key', table, [column])
    op.add_column('work_pins', sa.Column('author', sa.String(), nullable=True))
    op.add_column('work_pins', sa.Column('movedAt', sa.DateTime(timezone=True), nullable=True))
    op.add_column('work_pins', sa.Column('was', sa.String(), nullable=True))


def downgrade() -> None:
    """The cards made for employees and suppliers stay as ordinary clients: nothing entered is deleted."""
    for column in ('was', 'movedAt', 'author'):
        op.drop_column('work_pins', column)
    for table, column, _ in reversed(LINKS):
        op.drop_constraint(f'{table}_{column}_key', table, type_='unique')
        op.drop_constraint(f'{table}_{column}_fkey', table, type_='foreignkey')
        op.drop_column(table, column)
    for table in ('client_companies', 'contacts'):
        op.drop_column(table, 'isClient')
    op.drop_column('users', 'extraRoles')
