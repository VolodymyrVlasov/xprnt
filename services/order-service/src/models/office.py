"""«Курси валют» and «Довідники» of the settings."""
import uuid
from datetime import date, datetime
from typing import Optional

from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import _utcnow


class ExchangeRates(Base):
    """Own rates; the latest row is in force, the rest is the history."""

    __tablename__ = "exchange_rates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    eur: Mapped[float] = mapped_column(Float, nullable=False)
    usd: Mapped[float] = mapped_column(Float, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)


class RateRules(Base):
    """One row: how the own rates follow the National Bank, and its last known rates."""

    __tablename__ = "rate_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    mode: Mapped[str] = mapped_column(String(8), default="manual", nullable=False)
    reserve_pct: Mapped[float] = mapped_column("reservePct", Float, default=0, nullable=False)
    nbu_date: Mapped[Optional[date]] = mapped_column("nbuDate", Date, nullable=True)
    nbu_eur: Mapped[Optional[float]] = mapped_column("nbuEur", Float, nullable=True)
    nbu_usd: Mapped[Optional[float]] = mapped_column("nbuUsd", Float, nullable=True)


class DictionaryRows(Base):
    __tablename__ = "dictionary_rows"

    # made by the admin panel when a row is added
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    # suppliers, cancelReasons, backReasons, reprintReasons, refundReasons
    dictionary: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    # a supplier is a role of a card: of a company or of a person
    company_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "companyId", PG_UUID(as_uuid=True), ForeignKey("client_companies.id"), unique=True, nullable=True
    )
    contact_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "contactId", PG_UUID(as_uuid=True), ForeignKey("contacts.id"), unique=True, nullable=True
    )
