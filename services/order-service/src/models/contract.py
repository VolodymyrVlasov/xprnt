"""«Договори» with clients, their addenda and texts, the versions of the public offer.

The settings and the draft of the offer are in `panel_settings`.
"""
import uuid
from datetime import date, datetime
from typing import Any, Optional

from sqlalchemy import Boolean, CheckConstraint, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database import Base
from src.models.base import TimestampMixin, _utcnow

Uuid = PG_UUID(as_uuid=True)
Moment = DateTime(timezone=True)


class Signable:
    """A contract and an addendum are signed in one way."""

    # draft, sent, signed; «закінчується» and «завершено» follow from the dates
    state: Mapped[str] = mapped_column(String(8), default="draft", nullable=False)
    # {channel, email, at}
    sent: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    signed_at: Mapped[Optional[date]] = mapped_column("signedAt", Date, nullable=True)
    # {id, name, size} of a stored file
    scan: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # the text as it was sent; empty in a draft
    frozen: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # {pay: {kind, days, every, amount, advance}, limit, until}
    terms: Mapped[dict] = mapped_column(JSON, nullable=False)


class ContractTemplates(Base):
    __tablename__ = "contract_templates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    # contract, addendum
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String, nullable=False)
    # [{id, title, clauses}]
    sections: Mapped[list] = mapped_column(JSON, nullable=False)
    updated_at: Mapped[datetime] = mapped_column("updatedAt", Moment, default=_utcnow, nullable=False)


class Contracts(Signable, TimestampMixin, Base):
    __tablename__ = "contracts"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # «22/2026»: one numbering for all own companies
    number: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    date: Mapped[date] = mapped_column(Date, nullable=False)
    # the buyer is a company or a person
    payer_id: Mapped[Optional[uuid.UUID]] = mapped_column("payerId", Uuid, ForeignKey("client_companies.id"), index=True, nullable=True)
    contact_id: Mapped[Optional[uuid.UUID]] = mapped_column("contactId", Uuid, ForeignKey("contacts.id"), index=True, nullable=True)
    buyer_name: Mapped[str] = mapped_column("buyerName", String, nullable=False)
    signer: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    seller_id: Mapped[uuid.UUID] = mapped_column("sellerId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    template_id: Mapped[str] = mapped_column("templateId", String(36), ForeignKey("contract_templates.id"), nullable=False)
    prolong: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # own text; empty — the text of the template
    sections: Mapped[Optional[list]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # {date, reason}
    end: Mapped[Optional[dict]] = mapped_column("end", JSON(none_as_null=True), nullable=True)
    files: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    manager_name: Mapped[str] = mapped_column("managerName", String, nullable=False)

    addenda: Mapped[list["ContractAddenda"]] = relationship(
        order_by="ContractAddenda.number", cascade="all, delete-orphan", lazy="selectin"
    )
    events: Mapped[list["ContractEvents"]] = relationship(cascade="all, delete-orphan", lazy="raise", passive_deletes=True)

    __table_args__ = (CheckConstraint('("payerId" IS NULL) <> ("contactId" IS NULL)', name="ck_contracts_buyer"),)

    @property
    def buyer_id(self) -> uuid.UUID:
        return self.payer_id or self.contact_id  # type: ignore[return-value]

    def values(self) -> dict[str, Any]:
        """What the rules of the dates look at (services/contract_text.py)."""
        addenda = [{"state": a.state, "from": a.from_.isoformat(), "number": a.number, "terms": a.terms} for a in self.addenda]
        return {"state": self.state, "terms": self.terms, "prolong": self.prolong, "end": self.end, "addenda": addenda}


class ContractAddenda(Signable, Base):
    __tablename__ = "contract_addenda"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column("contractId", Uuid, ForeignKey("contracts.id", ondelete="CASCADE"), nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    date: Mapped[date] = mapped_column(Date, nullable=False)
    # the terms are valid from this day, but not before the signature
    from_: Mapped[date] = mapped_column("from", Date, nullable=False)

    __table_args__ = (UniqueConstraint("contractId", "number"),)


class ContractEvents(Base):
    __tablename__ = "contract_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    contract_id: Mapped[uuid.UUID] = mapped_column("contractId", Uuid, ForeignKey("contracts.id", ondelete="CASCADE"), index=True, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    sub: Mapped[str] = mapped_column(Text, default="", nullable=False)


class OfferVersions(Base):
    """A published version never changes: orders refer to it by their date."""

    __tablename__ = "offer_versions"

    version: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    from_: Mapped[date] = mapped_column("from", Date, unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String, nullable=False)
    sections: Mapped[list] = mapped_column(JSON, nullable=False)
    sheet: Mapped[dict] = mapped_column(JSON, nullable=False)
    published_by: Mapped[str] = mapped_column("publishedBy", String, nullable=False)
    published_at: Mapped[datetime] = mapped_column("publishedAt", Moment, default=_utcnow, nullable=False)
    reviewed_by: Mapped[str] = mapped_column("reviewedBy", String, nullable=False)
