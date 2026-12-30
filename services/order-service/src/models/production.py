"""«Графік робіт»: norms of the operations, the rules of the ready time, changes by hand and the plan itself."""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin

Uuid = PG_UUID(as_uuid=True)


class WorkNorms(TimestampMixin, Base):
    """How long an operation takes and who does it. The operations themselves come from the nomenclature and machines."""

    __tablename__ = "work_norms"

    # eq:<machine>/<option>, nom:<group>, pack
    key: Mapped[str] = mapped_column(String(160), primary_key=True)
    setup_min: Mapped[float] = mapped_column("setupMin", Float, nullable=False)
    # units per hour; NULL — only the preparation
    per_hour: Mapped[Optional[float]] = mapped_column("perHour", Float, nullable=True)
    # {employee: main | backup}
    people: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # the machine a work of the nomenclature occupies, chosen by a person: a laminator, a creaser
    machine_id: Mapped[Optional[uuid.UUID]] = mapped_column("machineId", Uuid, ForeignKey("equipment.id"), nullable=True)


class PlanSettings(TimestampMixin, Base):
    """The rule of the ready time of a branch; without a row it is as in the first branch."""

    __tablename__ = "plan_settings"

    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), primary_key=True)
    buffer_min: Mapped[int] = mapped_column("bufferMin", Integer, nullable=False)
    cutoff: Mapped[str] = mapped_column(String(5), nullable=False)
    standard_ready: Mapped[str] = mapped_column("standardReady", String(5), nullable=False)
    use_reserve: Mapped[bool] = mapped_column("useReserve", Boolean, nullable=False)
    backup_gain_min: Mapped[int] = mapped_column("backupGainMin", Integer, nullable=False)


class WorkPins(TimestampMixin, Base):
    """An operation moved by hand: another person, not earlier than `start` (local minute)."""

    __tablename__ = "work_pins"

    task_id: Mapped[str] = mapped_column("taskId", String(200), primary_key=True)
    employee_id: Mapped[Optional[uuid.UUID]] = mapped_column("employeeId", Uuid, ForeignKey("employees.id"), nullable=True)
    start: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    # who has handed the work over, when and whose it was; empty — only the time was changed
    author: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    moved_at: Mapped[Optional[datetime]] = mapped_column("movedAt", DateTime(timezone=True), nullable=True)
    was: Mapped[Optional[str]] = mapped_column(String, nullable=True)


class WorkTasks(Base):
    """The last plan. What has begun by now stays, the rest is planned again: services/production.py::advance."""

    __tablename__ = "work_tasks"

    # <order>:<line>:<operation>, <order>:pack
    id: Mapped[str] = mapped_column(String(200), primary_key=True)
    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), primary_key=True)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    employee_id: Mapped[uuid.UUID] = mapped_column("employeeId", Uuid, ForeignKey("employees.id"), nullable=False)
    begins: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True, nullable=False)
    # PlanTask of admin-v2
    task: Mapped[dict] = mapped_column(JSON, nullable=False)
