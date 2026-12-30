"""«Клієнти»: contacts (people), their companies (payers) and the journal of changes.

The old table `companies` has gone together with the old orders.
"""
import uuid
from datetime import date, datetime
from typing import Optional

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database import Base
from src.models.base import TimestampMixin, _utcnow


class ClientMixin(TimestampMixin):
    """What a contact and a company have in common."""

    name: Mapped[str] = mapped_column(String, nullable=False)
    # the name for comparison and everything the search looks at, see services/clients.py
    name_key: Mapped[str] = mapped_column("nameKey", String, default="", index=True, nullable=False)
    search: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # [{id, label, type, isDefault}]
    addresses: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # False: only an employee or a supplier, the journal of clients does not show it
    is_client: Mapped[bool] = mapped_column("isClient", Boolean, default=True, server_default="true", nullable=False)


class Contacts(ClientMixin, Base):
    __tablename__ = "contacts"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    manager_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "managerId", PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    # looks like this record; empty after «Це інша людина»
    duplicate_of_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "duplicateOfId", PG_UUID(as_uuid=True), ForeignKey("contacts.id"), index=True, nullable=True
    )
    # the record it was merged into; such a row is only for the history
    merged_into_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "mergedIntoId", PG_UUID(as_uuid=True), ForeignKey("contacts.id"), index=True, nullable=True
    )

    points: Mapped[list["ContactPoints"]] = relationship(
        order_by="ContactPoints.position", cascade="all, delete-orphan", lazy="selectin"
    )


class ContactPoints(Base):
    """Phones, e-mails and messengers of a contact; the first phone is the main one."""

    __tablename__ = "contact_points"

    contact_id: Mapped[uuid.UUID] = mapped_column(
        "contactId", PG_UUID(as_uuid=True), ForeignKey("contacts.id"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    value: Mapped[str] = mapped_column(String, primary_key=True, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)


class ClientCompanies(ClientMixin, Base):
    """Companies of clients. Not the companies the print shop sells from (`own_companies`)."""

    __tablename__ = "client_companies"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    full_name: Mapped[str] = mapped_column("fullName", String, default="", nullable=False)
    # ЄДРПОУ or РНОКПП; may be empty, may repeat
    code: Mapped[Optional[str]] = mapped_column(String(10), index=True, nullable=True)
    address: Mapped[str] = mapped_column(String, default="", nullable=False)
    email: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    phone: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    iban: Mapped[Optional[str]] = mapped_column(String(34), nullable=True)
    # NULL — not known
    vat: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    tax: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    edo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # made by the system without a contact: a bank feed, Вчасно.ЕДО
    source: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    manager_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "managerId", PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    duplicate_of_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "duplicateOfId", PG_UUID(as_uuid=True), ForeignKey("client_companies.id"), index=True, nullable=True
    )
    merged_into_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "mergedIntoId", PG_UUID(as_uuid=True), ForeignKey("client_companies.id"), index=True, nullable=True
    )


class CompanyMembers(Base):
    """A contact in a company; `until` — the link has ended, the row stays for the history."""

    __tablename__ = "company_members"

    contact_id: Mapped[uuid.UUID] = mapped_column(
        "contactId", PG_UUID(as_uuid=True), ForeignKey("contacts.id"), primary_key=True
    )
    company_id: Mapped[uuid.UUID] = mapped_column(
        "companyId", PG_UUID(as_uuid=True), ForeignKey("client_companies.id"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String, nullable=False)
    # the main company of the contact / the main contact of the company
    is_main: Mapped[bool] = mapped_column("isMain", Boolean, default=False, nullable=False)
    is_main_contact: Mapped[bool] = mapped_column("isMainContact", Boolean, default=False, nullable=False)
    since: Mapped[date] = mapped_column(Date, nullable=False)
    until: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column("createdAt", DateTime(timezone=True), default=_utcnow, nullable=False)


class ClientEvents(Base):
    """«Хронологія змін» of a contact or a company."""

    __tablename__ = "client_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # a contact or a company: the ids never meet
    client_id: Mapped[uuid.UUID] = mapped_column("clientId", PG_UUID(as_uuid=True), index=True, nullable=False)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    author_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "authorId", PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    # the name as it was then
    author: Mapped[str] = mapped_column(String, nullable=False)
    text: Mapped[str] = mapped_column(String, nullable=False)
    details: Mapped[str] = mapped_column(Text, default="", nullable=False)


class ClientTabs(Base):
    """Saved filters of a person in the journal of clients."""

    __tablename__ = "client_tabs"

    user_id: Mapped[uuid.UUID] = mapped_column(
        "userId", PG_UUID(as_uuid=True), ForeignKey("users.id"), primary_key=True
    )
    tabs: Mapped[list] = mapped_column(JSON, nullable=False)
