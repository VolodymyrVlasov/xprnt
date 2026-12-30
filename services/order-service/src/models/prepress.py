"""«Префлайт» and «Імпозинг»: what was found in the files of an order line and how it is laid on the sheet.

A line without a row has not been checked or laid out: lines sold before this section have none.
"""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin, _utcnow

Uuid = PG_UUID(as_uuid=True)
NullJSON = JSON(none_as_null=True)
Moment = DateTime(timezone=True)


class ItemChecks(TimestampMixin, Base):
    __tablename__ = "order_item_checks"

    item_id: Mapped[uuid.UUID] = mapped_column("itemId", Uuid, ForeignKey("order_items.id", ondelete="CASCADE"), primary_key=True)
    # what was checked: the files and the size; another key — the answer is out of date
    key: Mapped[str] = mapped_column(Text, nullable=False)
    # waits for the worker; the answer below is the previous one
    pending: Mapped[bool] = mapped_column(Boolean, default=True, index=True, nullable=False)
    # error, warn, ok; empty — not checked yet
    state: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    checks: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    file: Mapped[str] = mapped_column(Text, default="", nullable=False)
    profile: Mapped[str] = mapped_column(String, default="", nullable=False)
    log: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    duration_ms: Mapped[int] = mapped_column("durationMs", Integer, default=0, nullable=False)
    started_by: Mapped[str] = mapped_column("startedBy", String, default="", nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    # {by, at, reason}: a person has accepted the error
    approved: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    # the program did not answer: ask again then
    retry_at: Mapped[Optional[datetime]] = mapped_column("retryAt", Moment, nullable=True)


class ItemLayouts(TimestampMixin, Base):
    __tablename__ = "order_item_layouts"

    item_id: Mapped[uuid.UUID] = mapped_column("itemId", Uuid, ForeignKey("order_items.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(Text, nullable=False)
    pending: Mapped[bool] = mapped_column(Boolean, default=True, index=True, nullable=False)
    # ready, error
    state: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    problem: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    # set by hand: {sheetId, gapMm, turn, overs}; empty — as in the product
    params: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    # SheetLayout of admin-v2 features/prepress/types.ts
    layout: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    # [{label, name, id}] made by a connected program
    files: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    log: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # {by, at}; empty — made by the system
    done: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    retry_at: Mapped[Optional[datetime]] = mapped_column("retryAt", Moment, nullable=True)
