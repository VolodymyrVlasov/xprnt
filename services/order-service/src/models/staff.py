"""People of the print shop: branches, employees, their schedules and shifts, and the sign-in sessions of every user."""
import uuid
from datetime import date, datetime
from typing import Optional

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database import Base
from src.models.base import TimestampMixin, _utcnow


class Branches(TimestampMixin, Base):
    __tablename__ = "branches"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String, nullable=False)
    city: Mapped[str] = mapped_column(String, default="", nullable=False)
    address: Mapped[str] = mapped_column(String, default="", nullable=False)
    sign: Mapped[str] = mapped_column(String, default="", nullable=False)
    map: Mapped[str] = mapped_column(String, default="", nullable=False)
    phone: Mapped[str] = mapped_column(String, default="", nullable=False)
    messenger_phone: Mapped[str] = mapped_column("messengerPhone", String, default="", nullable=False)
    pickup: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    workshop: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    shelf: Mapped[str] = mapped_column(String, default="", nullable=False)
    # {days, start, end, lunchStart, lunchMinutes}
    hours: Mapped[dict] = mapped_column(JSON, nullable=False)
    transfer_hours: Mapped[int] = mapped_column("transferHours", Integer, default=0, nullable=False)


class WorkSchedules(TimestampMixin, Base):
    __tablename__ = "work_schedules"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    rule: Mapped[dict] = mapped_column(JSON, nullable=False)


class Employees(TimestampMixin, Base):
    """The working side of a user with a staff role; the role and the password are in `users`.

    The name, phones and e-mails are in the card of the person (`contacts`), `users` keeps a copy of the main ones for the
    sign-in: services/people.py keeps both the same.
    """

    __tablename__ = "employees"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id"), primary_key=True)
    # NULL only until the server starts next time: seeds.py makes the missing cards
    contact_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "contactId", PG_UUID(as_uuid=True), ForeignKey("contacts.id"), unique=True, nullable=True
    )
    title: Mapped[str] = mapped_column(String, default="", nullable=False)
    plan: Mapped[str] = mapped_column(String(16), default="none", nullable=False)
    schedule_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "scheduleId", PG_UUID(as_uuid=True), ForeignKey("work_schedules.id"), nullable=True
    )
    other_job: Mapped[Optional[dict]] = mapped_column("otherJob", JSON(none_as_null=True), nullable=True)
    absences: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    branch_id: Mapped[uuid.UUID] = mapped_column(
        "branchId", PG_UUID(as_uuid=True), ForeignKey("branches.id"), nullable=False
    )
    extra_branch_ids: Mapped[list] = mapped_column("extraBranchIds", JSON, default=list, nullable=False)

    # the link that lets the person set a password: signed with this one-time value (see services/access.py)
    link_nonce: Mapped[Optional[str]] = mapped_column("linkNonce", String(64), nullable=True)
    link_until: Mapped[Optional[datetime]] = mapped_column("linkUntil", DateTime(timezone=True), nullable=True)
    access_changed_at: Mapped[Optional[datetime]] = mapped_column(
        "accessChangedAt", DateTime(timezone=True), nullable=True
    )
    access_changed_by: Mapped[Optional[str]] = mapped_column("accessChangedBy", String, nullable=True)

    user: Mapped["Users"] = relationship("Users", lazy="joined", innerjoin=True)  # type: ignore[name-defined]


class Shifts(Base):
    """A day set by hand or by the distribution; without hours it is a day off. No row: the day follows the schedule."""

    __tablename__ = "shifts"

    employee_id: Mapped[uuid.UUID] = mapped_column(
        "employeeId", PG_UUID(as_uuid=True), ForeignKey("employees.id"), primary_key=True
    )
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    start: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    end: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    branch_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "branchId", PG_UUID(as_uuid=True), ForeignKey("branches.id"), nullable=True
    )


class UserSessions(Base):
    __tablename__ = "user_sessions"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        "userId", PG_UUID(as_uuid=True), ForeignKey("users.id"), index=True, nullable=False
    )
    device: Mapped[str] = mapped_column(String, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column("createdAt", DateTime(timezone=True), default=_utcnow, nullable=False)
    seen_at: Mapped[datetime] = mapped_column("seenAt", DateTime(timezone=True), default=_utcnow, nullable=False)


class RoleRights(Base):
    """«Права доступу»: only what differs from the defaults of services/rights.py."""

    __tablename__ = "role_rights"

    role: Mapped[str] = mapped_column(String(16), primary_key=True)
    key: Mapped[str] = mapped_column(String(32), primary_key=True)
    allowed: Mapped[bool] = mapped_column(Boolean, nullable=False)


class OwnCompanies(TimestampMixin, Base):
    """«Компанії»: legal entities the print shop sells from. Not the companies of clients (`companies`)."""

    __tablename__ = "own_companies"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    form: Mapped[str] = mapped_column(String(8), nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    # РНОКПП or ЄДРПОУ; NULL — not entered yet
    code: Mapped[Optional[str]] = mapped_column(String(10), unique=True, nullable=True)
    vat_code: Mapped[str] = mapped_column("vatCode", String(12), default="", nullable=False)
    address: Mapped[str] = mapped_column(String, default="", nullable=False)
    director: Mapped[str] = mapped_column(String, default="", nullable=False)
    tax: Mapped[str] = mapped_column(String(16), nullable=False)
    vat: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # takes cash and cards, so it has a cash register
    retail: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # {year, amount}: income the system does not know about
    other_income: Mapped[dict] = mapped_column("otherIncome", JSON, nullable=False)
    is_default: Mapped[bool] = mapped_column("isDefault", Boolean, default=False, nullable=False)
    # [{id, iban, isMain}]
    accounts: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
