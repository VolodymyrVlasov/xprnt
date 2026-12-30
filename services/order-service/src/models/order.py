"""«Замовлення»: orders, their items as they were sold, the history, comments, payments and printed documents."""
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database import Base
from src.models.base import TimestampMixin, _utcnow

Uuid = PG_UUID(as_uuid=True)
Money = Numeric(12, 2)
Moment = DateTime(timezone=True)


class OrderCounters(Base):
    """The last number given: W, O — orders, НР — payments, ПП — returned money, ЗВ — super-orders, РФ — their invoices."""

    __tablename__ = "order_counters"

    key: Mapped[str] = mapped_column(String(8), primary_key=True)
    last: Mapped[int] = mapped_column(Integer, nullable=False)


class Orders(TimestampMixin, Base):
    __tablename__ = "orders"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # W — from the site, O — made in the office; the number has at least four digits: O-0042
    source: Mapped[str] = mapped_column(String(1), nullable=False)
    number_id: Mapped[int] = mapped_column("numberId", Integer, nullable=False)
    number: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)

    # «Контакт» and «Платник»; without a payer the contact pays personally. The names are as they were then
    contact_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "contactId", Uuid, ForeignKey("contacts.id"), index=True, nullable=True
    )
    payer_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "payerId", Uuid, ForeignKey("client_companies.id"), index=True, nullable=True
    )
    contact_name: Mapped[str] = mapped_column("contactName", String, nullable=False)
    payer_name: Mapped[Optional[str]] = mapped_column("payerName", String, nullable=True)
    # the own company that sells
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    # who accepts and hands over, who makes
    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), index=True, nullable=False)
    production_branch_id: Mapped[uuid.UUID] = mapped_column(
        "productionBranchId", Uuid, ForeignKey("branches.id"), index=True, nullable=False
    )
    # empty — an order of the site nobody has accepted yet
    manager_id: Mapped[Optional[uuid.UUID]] = mapped_column("managerId", Uuid, ForeignKey("users.id"), index=True, nullable=True)
    manager_name: Mapped[Optional[str]] = mapped_column("managerName", String, nullable=True)

    # «ЗВ-0001»: one invoice for several orders, its money comes through it
    super_order: Mapped[Optional[str]] = mapped_column(
        "superOrder", String(16), ForeignKey("super_orders.number"), index=True, nullable=True
    )

    status: Mapped[str] = mapped_column(String(20), index=True, nullable=False)
    payment_status: Mapped[str] = mapped_column("paymentStatus", String(12), default="pending", nullable=False)
    payment_method: Mapped[Optional[str]] = mapped_column("paymentMethod", String(12), nullable=True)
    # what the client pays, after every discount; `discount` — the part given to the whole order
    total: Mapped[Decimal] = mapped_column(Money, nullable=False)
    discount: Mapped[Decimal] = mapped_column(Money, default=0, nullable=False)

    channel: Mapped[str] = mapped_column(String(16), nullable=False)
    urgent: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # {type, ttn, city, point}
    delivery: Mapped[dict] = mapped_column(JSON, nullable=False)
    summary: Mapped[str] = mapped_column(Text, default="", nullable=False)

    finish_at: Mapped[Optional[datetime]] = mapped_column("finishAt", Moment, nullable=True)
    deadline_has_time: Mapped[bool] = mapped_column("deadlineHasTime", Boolean, default=True, nullable=False)
    ready_at: Mapped[Optional[datetime]] = mapped_column("readyAt", Moment, nullable=True)
    done_at: Mapped[Optional[datetime]] = mapped_column("doneAt", Moment, nullable=True)
    canceled_from: Mapped[Optional[str]] = mapped_column("canceledFrom", String(20), nullable=True)
    # went into work by itself after the payment: a canceled payment takes it back
    auto_started: Mapped[bool] = mapped_column("autoStarted", Boolean, default=False, nullable=False)

    # the order it was made from; `reprint` — {number, reason, responsible, loss}, only for a reprint
    origin_id: Mapped[Optional[uuid.UUID]] = mapped_column("originId", Uuid, ForeignKey("orders.id"), index=True, nullable=True)
    reprint: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)

    # made from an old order of BAF: {id, number, method, discount}; `baf_paid` — what the client had paid there.
    # It is received, but is not a payment of the program: it was counted and fiscalized in BAF
    baf: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    baf_paid: Mapped[Decimal] = mapped_column("bafPaid", Money, default=0, server_default="0", nullable=False)

    items: Mapped[list["OrderItems"]] = relationship(
        order_by="OrderItems.position", cascade="all, delete-orphan", lazy="selectin"
    )

    __table_args__ = (UniqueConstraint("source", "numberId"), Index("ix_orders_createdAt", "createdAt"))


class OrderItems(Base):
    """A line as it was sold: a product or a price changed later does not change it."""

    __tablename__ = "order_items"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    params: Mapped[str] = mapped_column(Text, default="", nullable=False)
    qty: Mapped[int] = mapped_column(Integer, nullable=False)
    unit: Mapped[str] = mapped_column(String(16), nullable=False)
    # of the whole line, before its discount
    price: Mapped[Decimal] = mapped_column(Money, nullable=False)
    discount: Mapped[Decimal] = mapped_column(Money, default=0, nullable=False)
    minutes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    layout_ok: Mapped[bool] = mapped_column("layoutOk", Boolean, default=False, nullable=False)
    preflight_ok: Mapped[bool] = mapped_column("preflightOk", Boolean, default=False, nullable=False)
    impose_ok: Mapped[bool] = mapped_column("imposeOk", Boolean, default=False, nullable=False)
    ready: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # the product of the constructor; it may be deleted there, so there is no foreign key
    product_id: Mapped[Optional[str]] = mapped_column("productId", String(64), nullable=True)
    materials: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    consumption: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    work: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    files: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # the values of the calculator, «Редагувати» opens it with them
    config: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)


class OrderEvents(Base):
    """«Хронологія»."""

    __tablename__ = "order_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    author_id: Mapped[Optional[uuid.UUID]] = mapped_column("authorId", Uuid, ForeignKey("users.id"), nullable=True)
    author: Mapped[str] = mapped_column(String, nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    group: Mapped[str] = mapped_column(String(16), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    # {from, to, old, new, skipped}: only what the event has
    data: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)


class OrderComments(Base):
    __tablename__ = "order_comments"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    author_id: Mapped[Optional[uuid.UUID]] = mapped_column("authorId", Uuid, ForeignKey("users.id"), nullable=True)
    author: Mapped[str] = mapped_column(String, nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    file: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # written by the program: a state taken back, a ready item
    system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class OrderPayments(Base):
    """Money of an order. A mistaken payment is canceled, never deleted."""

    __tablename__ = "order_payments"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # of the form: sent twice, it makes one payment
    key: Mapped[Optional[str]] = mapped_column(String(64), unique=True, nullable=True)
    number: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), index=True, nullable=False)
    method: Mapped[str] = mapped_column(String(12), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, nullable=False)
    # number of the transaction or of the bank document
    external_id: Mapped[Optional[str]] = mapped_column("externalId", String(128), nullable=True)
    # {author, manual, at, reason}
    posting: Mapped[dict] = mapped_column(JSON, nullable=False)
    canceled: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # the operation of the statement that proves it
    operation_id: Mapped[Optional[uuid.UUID]] = mapped_column("operationId", Uuid, ForeignKey("bank_operations.id"), nullable=True)
    # a part of the payment of a super-order: «НР-00012/2»
    super_payment_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "superPaymentId", Uuid, ForeignKey("super_order_payments.id"), index=True, nullable=True
    )
    # when the bank or the service confirmed what a person had entered
    confirmed_at: Mapped[Optional[datetime]] = mapped_column("confirmedAt", Moment, nullable=True)


class IssuedForms(Base):
    """Documents that were printed: only the number and the date, the sheet is made again when needed."""

    __tablename__ = "issued_forms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # of an order or of a super-order
    order_id: Mapped[Optional[uuid.UUID]] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), nullable=True)
    super_order: Mapped[Optional[str]] = mapped_column(
        "superOrder", String(16), ForeignKey("super_orders.number", ondelete="CASCADE"), index=True, nullable=True
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    number: Mapped[str] = mapped_column(String(32), nullable=False)
    date: Mapped[date] = mapped_column(Date, nullable=False)
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    # a digest of the order as it was printed: another one — it has changed since
    state: Mapped[str] = mapped_column(String(64), nullable=False)

    __table_args__ = (UniqueConstraint("orderId", "kind", "number"), UniqueConstraint("superOrder", "kind", "number"))


class OrderViews(Base):
    """The journal as a person has set it: own tabs and columns. NULL — the default."""

    __tablename__ = "order_views"

    user_id: Mapped[uuid.UUID] = mapped_column("userId", Uuid, ForeignKey("users.id"), primary_key=True)
    tabs: Mapped[Optional[list]] = mapped_column(JSON(none_as_null=True), nullable=True)
    columns: Mapped[Optional[list]] = mapped_column(JSON(none_as_null=True), nullable=True)
