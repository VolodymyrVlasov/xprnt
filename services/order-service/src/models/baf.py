"""Import from BAF: what was imported and when, codes of BAF, its old orders.

An old order is not an order of the program: it lies in its own table, so the schedule, the stock, the cash desk,
messages to clients and the revenue never see it.
"""
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, Date, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin, _utcnow
from src.models.order import Money, Moment, Uuid


class BafImports(Base):
    __tablename__ = "baf_imports"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # of the wizard: sent twice, it is written once
    key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, index=True, nullable=False)
    author_id: Mapped[Optional[uuid.UUID]] = mapped_column("authorId", Uuid, ForeignKey("users.id"), nullable=True)
    author: Mapped[str] = mapped_column(String, nullable=False)
    # names of the files
    files: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # ImportResult of schemas/baf.py
    result: Mapped[dict] = mapped_column(JSON, nullable=False)
    undone_at: Mapped[Optional[datetime]] = mapped_column("undoneAt", Moment, nullable=True)
    undone_by: Mapped[Optional[str]] = mapped_column("undoneBy", String, nullable=True)


class BafImportRows(Base):
    """A record an import has created or changed, to be able to cancel the import."""

    __tablename__ = "baf_import_rows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    import_id: Mapped[uuid.UUID] = mapped_column("importId", Uuid, ForeignKey("baf_imports.id", ondelete="CASCADE"), index=True, nullable=False)
    # contact, company, member, supplier, item, order, link
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    ref: Mapped[str] = mapped_column(String(200), nullable=False)
    # NULL — was created
    before: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    after: Mapped[dict] = mapped_column(JSON, nullable=False)


class BafLinks(Base):
    """A code of BAF and the record it means here. A record joined from two may have several codes."""

    __tablename__ = "baf_links"

    # contact, company, item
    kind: Mapped[str] = mapped_column(String(12), primary_key=True)
    code: Mapped[str] = mapped_column(String(64), primary_key=True)
    # id of the record
    ref: Mapped[str] = mapped_column(String(36), nullable=False)
    # the values BAF gave the last time: what differs from them here was changed by a person
    data: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)

    __table_args__ = (Index("ix_baf_links_ref", "kind", "ref"),)


class BafOrders(TimestampMixin, Base):
    """An old order, only to read and to make a new one from."""

    __tablename__ = "baf_orders"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # numbers of BAF start again every year
    number: Mapped[str] = mapped_column(String(64), nullable=False)
    day: Mapped[date] = mapped_column(Date, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, index=True, nullable=False)
    contact_id: Mapped[Optional[uuid.UUID]] = mapped_column("contactId", Uuid, ForeignKey("contacts.id"), index=True, nullable=True)
    company_id: Mapped[Optional[uuid.UUID]] = mapped_column("companyId", Uuid, ForeignKey("client_companies.id"), index=True, nullable=True)
    total: Mapped[Decimal] = mapped_column(Money, nullable=False)
    paid: Mapped[Decimal] = mapped_column(Money, nullable=False)
    # as it is written in BAF
    state: Mapped[str] = mapped_column(String, default="", nullable=False)
    payment: Mapped[str] = mapped_column(String, default="", nullable=False)
    method: Mapped[Optional[str]] = mapped_column(String(12), nullable=True)
    manager: Mapped[str] = mapped_column(String, default="", nullable=False)
    deadline: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    # not finished in BAF: may be turned into a new order, its money counts there
    open: Mapped[bool] = mapped_column(Boolean, nullable=False)
    # [{name, qty, unit, price, sum}]
    lines: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # number, client, manager and goods for the search
    search: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # the order made from it
    order_id: Mapped[Optional[uuid.UUID]] = mapped_column("orderId", Uuid, ForeignKey("orders.id", ondelete="SET NULL"), unique=True, nullable=True)

    __table_args__ = (UniqueConstraint("number", "day"),)


class BafRefunds(Base):
    """Money paid in BAF and given back here. The payment itself is not here: it is `orders.bafPaid`."""

    __tablename__ = "baf_refunds"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # of the form: sent twice, it gives the money once
    key: Mapped[Optional[str]] = mapped_column(String(64), index=True, nullable=True)
    number: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    # who gives the money back: it lowers the income of this company
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    method: Mapped[str] = mapped_column(String(12), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, nullable=False)
    posting: Mapped[dict] = mapped_column(JSON, nullable=False)
    # [{itemId, name, quantity, sum, materials}]
    returned: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
