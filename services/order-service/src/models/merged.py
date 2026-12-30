"""«Зведені замовлення»: orders of one payer with one invoice.

Money is always kept by order: a payment of a super-order is split over its orders, the oldest first, into rows of
`order_payments`. So the income, the receipts, the balance of a client and the bank count it as any other money.
"""
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import CheckConstraint, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin, _utcnow
from src.models.order import Money, Moment, Uuid


class SuperOrders(TimestampMixin, Base):
    __tablename__ = "super_orders"

    # «ЗВ-0001», never given twice
    number: Mapped[str] = mapped_column(String(16), primary_key=True)
    payer_id: Mapped[Optional[uuid.UUID]] = mapped_column("payerId", Uuid, ForeignKey("client_companies.id"), index=True, nullable=True)
    contact_id: Mapped[Optional[uuid.UUID]] = mapped_column("contactId", Uuid, ForeignKey("contacts.id"), index=True, nullable=True)
    payer_name: Mapped[str] = mapped_column("payerName", String, nullable=False)
    # empty — «<payer> · <period>», follows the orders
    title: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    manager_name: Mapped[str] = mapped_column("managerName", String, nullable=False)
    # when to issue the invoice; empty — as the contract says today
    rule: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # «РФ-00201» and {companyId, date, dueDate, amount, channels, sentAt, problem}
    invoice_number: Mapped[Optional[str]] = mapped_column("invoiceNumber", String(16), unique=True, nullable=True)
    invoice: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)

    __table_args__ = (CheckConstraint('("payerId" IS NULL) <> ("contactId" IS NULL)', name="ck_super_orders_payer"),)

    @property
    def buyer_id(self) -> uuid.UUID:
        return self.payer_id or self.contact_id  # type: ignore[return-value]


class SuperOrderPayments(Base):
    """One transfer for the whole document; its parts are in `order_payments`."""

    __tablename__ = "super_order_payments"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    key: Mapped[Optional[str]] = mapped_column(String(64), unique=True, nullable=True)
    number: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    super_order: Mapped[str] = mapped_column("superOrder", String(16), ForeignKey("super_orders.number"), index=True, nullable=False)
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    method: Mapped[str] = mapped_column(String(12), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, nullable=False)
    posting: Mapped[dict] = mapped_column(JSON, nullable=False)
    canceled: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    operation_id: Mapped[Optional[uuid.UUID]] = mapped_column("operationId", Uuid, ForeignKey("bank_operations.id"), nullable=True)


class SuperOrderEvents(Base):
    __tablename__ = "super_order_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    super_order: Mapped[str] = mapped_column("superOrder", String(16), ForeignKey("super_orders.number", ondelete="CASCADE"), index=True, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    sub: Mapped[str] = mapped_column(Text, default="", nullable=False)
