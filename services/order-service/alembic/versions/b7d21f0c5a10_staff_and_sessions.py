"""staff: branches, employees, schedules, shifts, sign-in sessions

Revision ID: b7d21f0c5a10
Revises: e1361449d10b
Create Date: 2026-12-29 23:40:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from passlib.context import CryptContext
from sqlalchemy.dialects import postgresql

revision: str = "b7d21f0c5a10"
down_revision: Union[str, None] = "e1361449d10b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def _stamps() -> list[sa.Column]:
    return [sa.Column("createdAt", TS, nullable=False), sa.Column("updatedAt", TS, nullable=False)]


def upgrade() -> None:
    op.create_table(
        "branches",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("city", sa.String(), nullable=False),
        sa.Column("address", sa.String(), nullable=False),
        sa.Column("sign", sa.String(), nullable=False),
        sa.Column("map", sa.String(), nullable=False),
        sa.Column("phone", sa.String(), nullable=False),
        sa.Column("messengerPhone", sa.String(), nullable=False),
        sa.Column("pickup", sa.Boolean(), nullable=False),
        sa.Column("workshop", sa.Boolean(), nullable=False),
        sa.Column("shelf", sa.String(), nullable=False),
        sa.Column("hours", postgresql.JSON(), nullable=False),
        sa.Column("transferHours", sa.Integer(), nullable=False),
        *_stamps(),
    )
    op.create_table(
        "work_schedules",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("name", sa.String(), nullable=False, unique=True),
        sa.Column("rule", postgresql.JSON(), nullable=False),
        *_stamps(),
    )
    op.create_table(
        "employees",
        sa.Column("id", UUID, sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("plan", sa.String(16), nullable=False),
        sa.Column("scheduleId", UUID, sa.ForeignKey("work_schedules.id"), nullable=True),
        sa.Column("otherJob", postgresql.JSON(), nullable=True),
        sa.Column("absences", postgresql.JSON(), nullable=False),
        sa.Column("branchId", UUID, sa.ForeignKey("branches.id"), nullable=False),
        sa.Column("extraBranchIds", postgresql.JSON(), nullable=False),
        sa.Column("linkNonce", sa.String(64), nullable=True),
        sa.Column("linkUntil", TS, nullable=True),
        sa.Column("accessChangedAt", TS, nullable=True),
        sa.Column("accessChangedBy", sa.String(), nullable=True),
        *_stamps(),
    )
    op.create_table(
        "shifts",
        sa.Column("employeeId", UUID, sa.ForeignKey("employees.id"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("start", sa.String(5), nullable=True),
        sa.Column("end", sa.String(5), nullable=True),
        sa.Column("branchId", UUID, sa.ForeignKey("branches.id"), nullable=True),
    )
    op.create_table(
        "user_sessions",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("userId", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("device", sa.String(), nullable=False),
        sa.Column("createdAt", TS, nullable=False),
        sa.Column("seenAt", TS, nullable=False),
    )
    op.create_index("ix_user_sessions_userId", "user_sessions", ["userId"])
    op.add_column("users", sa.Column("isActive", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("users", sa.Column("lastLoginAt", TS, nullable=True))
    op.add_column("users", sa.Column("passwordChangedAt", TS, nullable=True))
    op.alter_column("users", "companyId", existing_type=UUID, nullable=True)
    op.alter_column("users", "email", existing_type=sa.String(), nullable=True)
    _drop_known_password()


def _drop_known_password() -> None:
    """The admin of the old seeds had one password for every installation, written in the code: it must not work."""
    users = sa.table("users", sa.column("email", sa.String), sa.column("hashed_password", sa.String))
    db = op.get_bind()
    old = db.execute(sa.select(users.c.hashed_password).where(users.c.email == "admin@xprnt.com")).scalar()
    if old and CryptContext(schemes=["bcrypt"]).verify("Admin123!", old):
        db.execute(users.update().where(users.c.email == "admin@xprnt.com").values(hashed_password=None))


def downgrade() -> None:
    # fails when there are users without a company or an e-mail: fill those in first
    op.alter_column("users", "email", existing_type=sa.String(), nullable=False)
    op.alter_column("users", "companyId", existing_type=UUID, nullable=False)
    op.drop_column("users", "passwordChangedAt")
    op.drop_column("users", "lastLoginAt")
    op.drop_column("users", "isActive")
    op.drop_index("ix_user_sessions_userId", table_name="user_sessions")
    for table in ("user_sessions", "shifts", "employees", "work_schedules", "branches"):
        op.drop_table(table)
