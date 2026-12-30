"""«Склад»: what lies on the shelves of every branch and the documents that change it.

A balance changes only in services/stock.py::apply, together with the lines of a document.
"""
import uuid
from datetime import date, datetime
from typing import Optional

from sqlalchemy import Date, DateTime, Float, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, deferred, mapped_column

from src.database import Base
from src.models.base import TimestampMixin, _utcnow
from src.models.equipment import Money

Uuid = PG_UUID(as_uuid=True)
Moment = DateTime(timezone=True)
# sheets and pieces are whole, metres have two decimals
Qty = Numeric(14, 2, asdecimal=False)


class StockBalances(Base):
    """Sheets, pieces and metres of a position in one size; may be below zero. Roll positions have `stock_rolls` instead."""

    __tablename__ = "stock_balances"

    item_id: Mapped[int] = mapped_column("itemId", Integer, ForeignKey("nom_items.id"), primary_key=True)
    # id of a row of nom_items.sizes
    size_id: Mapped[str] = mapped_column("sizeId", String(64), primary_key=True)
    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), primary_key=True)
    qty: Mapped[float] = mapped_column(Qty, nullable=False)


class StockRolls(Base):
    __tablename__ = "stock_rolls"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # R-0001
    number: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    item_id: Mapped[int] = mapped_column("itemId", Integer, ForeignKey("nom_items.id"), index=True, nullable=False)
    # id of a row of nom_items.rollWidths
    size_id: Mapped[str] = mapped_column("sizeId", String(64), nullable=False)
    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), nullable=False)
    length_m: Mapped[float] = mapped_column("lengthM", Qty, nullable=False)
    rest_mp: Mapped[float] = mapped_column("restMp", Qty, nullable=False)
    # new, open, closed
    status: Mapped[str] = mapped_column(String(8), nullable=False)
    opened_at: Mapped[Optional[date]] = mapped_column("openedAt", Date, nullable=True)
    # number of the transfer the roll travels in
    in_transit: Mapped[Optional[str]] = mapped_column("inTransit", String(16), nullable=True)


class StockDocs(TimestampMixin, Base):
    __tablename__ = "stock_docs"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # receipt, writeoff, order, close, count, transfer
    type: Mapped[str] = mapped_column(String(12), index=True, nullable=False)
    # ПН-, СП-, ПО-, ПМ-; the number of the order or of the closed roll
    number: Mapped[str] = mapped_column(String(16), nullable=False)
    # one branch — one stock; a transfer leaves from here
    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), index=True, nullable=False)
    to_branch_id: Mapped[Optional[uuid.UUID]] = mapped_column("toBranchId", Uuid, ForeignKey("branches.id"), nullable=True)
    # draft, counting, transit, posted, canceled
    state: Mapped[str] = mapped_column(String(12), nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, index=True, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    canceled_at: Mapped[Optional[datetime]] = mapped_column("canceledAt", Moment, nullable=True)
    canceled_by: Mapped[Optional[str]] = mapped_column("canceledBy", String, nullable=True)
    comment: Mapped[str] = mapped_column(Text, default="", nullable=False)
    reason: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    # the row of the journal as it was when the document was saved; ₴ at cost, NULL — not posted
    summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    amount: Mapped[Optional[float]] = mapped_column(Qty, nullable=True)

    order_id: Mapped[Optional[uuid.UUID]] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=True)
    supplier_id: Mapped[Optional[str]] = mapped_column("supplierId", String(64), ForeignKey("dictionary_rows.id"), nullable=True)
    invoice_no: Mapped[str] = mapped_column("invoiceNo", String, default="", nullable=False)
    # the form of a receipt, a count or a transfer (features/stock/types.ts); large, the journal does not read it
    data: Mapped[dict] = deferred(mapped_column(JSON, default=dict, nullable=False))


class StockLines(Base):
    """A change of the stock made by a posted document. Never changed: a canceled document keeps its lines."""

    __tablename__ = "stock_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    doc_id: Mapped[uuid.UUID] = mapped_column("docId", Uuid, ForeignKey("stock_docs.id"), index=True, nullable=False)
    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), nullable=False)
    item_id: Mapped[int] = mapped_column("itemId", Integer, ForeignKey("nom_items.id"), nullable=False)
    size_id: Mapped[str] = mapped_column("sizeId", String(64), nullable=False)
    # number of the roll; NULL for a roll position — there was no roll to take from
    roll: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    qty: Mapped[float] = mapped_column(Qty, nullable=False)
    # a transfer leaves and arrives at different moments
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    # ₴ per unit of the stock when the document was posted
    cost: Mapped[float] = mapped_column(Money, nullable=False)

    __table_args__ = (Index("ix_stock_lines_item_size", "itemId", "sizeId"),)


class StockAliases(Base):
    """What a name in the documents of a supplier means: the position chosen the last time."""

    __tablename__ = "stock_aliases"

    supplier_id: Mapped[str] = mapped_column(
        "supplierId", String(64), ForeignKey("dictionary_rows.id", ondelete="CASCADE"), primary_key=True
    )
    text: Mapped[str] = mapped_column(String(300), primary_key=True)
    item_id: Mapped[int] = mapped_column("itemId", Integer, ForeignKey("nom_items.id"), nullable=False)
    size_id: Mapped[str] = mapped_column("sizeId", String(64), nullable=False)
    per_pack: Mapped[float] = mapped_column("perPack", Float, nullable=False)


class StockPacks(Base):
    """«В упаковці» of the last receipt of a position."""

    __tablename__ = "stock_packs"

    item_id: Mapped[int] = mapped_column("itemId", Integer, ForeignKey("nom_items.id"), primary_key=True)
    size_id: Mapped[str] = mapped_column("sizeId", String(64), primary_key=True)
    per_pack: Mapped[float] = mapped_column("perPack", Float, nullable=False)
