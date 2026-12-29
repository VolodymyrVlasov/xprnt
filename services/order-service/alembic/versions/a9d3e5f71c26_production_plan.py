"""schedule of the workshop: norms of time, the rule of the ready time, changes by hand, the plan

Revision ID: a9d3e5f71c26
Revises: e7f0a2c95b18
Create Date: 2026-12-29 23:04:15.143511

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'a9d3e5f71c26'
down_revision: Union[str, None] = 'e7f0a2c95b18'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('plan_settings',
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('bufferMin', sa.Integer(), nullable=False),
    sa.Column('cutoff', sa.String(length=5), nullable=False),
    sa.Column('standardReady', sa.String(length=5), nullable=False),
    sa.Column('useReserve', sa.Boolean(), nullable=False),
    sa.Column('backupGainMin', sa.Integer(), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.PrimaryKeyConstraint('branchId')
    )
    op.create_table('work_pins',
    sa.Column('taskId', sa.String(length=200), nullable=False),
    sa.Column('employeeId', sa.UUID(), nullable=True),
    sa.Column('start', sa.String(length=16), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['employeeId'], ['employees.id'], ),
    sa.PrimaryKeyConstraint('taskId')
    )
    op.create_table('work_norms',
    sa.Column('key', sa.String(length=160), nullable=False),
    sa.Column('setupMin', sa.Float(), nullable=False),
    sa.Column('perHour', sa.Float(), nullable=True),
    sa.Column('people', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('machineId', sa.UUID(), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['machineId'], ['equipment.id'], ),
    sa.PrimaryKeyConstraint('key')
    )
    op.create_table('work_tasks',
    sa.Column('id', sa.String(length=200), nullable=False),
    sa.Column('branchId', sa.UUID(), nullable=False),
    sa.Column('orderId', sa.UUID(), nullable=False),
    sa.Column('employeeId', sa.UUID(), nullable=False),
    sa.Column('begins', sa.DateTime(timezone=True), nullable=False),
    sa.Column('ends', sa.DateTime(timezone=True), nullable=False),
    sa.Column('task', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.ForeignKeyConstraint(['branchId'], ['branches.id'], ),
    sa.ForeignKeyConstraint(['employeeId'], ['employees.id'], ),
    sa.ForeignKeyConstraint(['orderId'], ['orders.id'], ),
    sa.PrimaryKeyConstraint('id', 'branchId')
    )
    op.create_index(op.f('ix_work_tasks_ends'), 'work_tasks', ['ends'], unique=False)
    op.create_index(op.f('ix_work_tasks_orderId'), 'work_tasks', ['orderId'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_work_tasks_orderId'), table_name='work_tasks')
    op.drop_index(op.f('ix_work_tasks_ends'), table_name='work_tasks')
    op.drop_table('work_tasks')
    op.drop_table('work_norms')
    op.drop_table('work_pins')
    op.drop_table('plan_settings')
