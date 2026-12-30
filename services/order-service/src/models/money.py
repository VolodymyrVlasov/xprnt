"""«Каса»: connections of the own companies, shifts and receipts of their cash registers, returned money."""
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin, _utcnow
from src.models.order import Money, Moment, Uuid


class MoneyConnections(TimestampMixin, Base):
    """A service of a company: a cash register, LiqPay, monopay, a bank. Its key is in `module_keys`."""

    __tablename__ = "money_connections"

    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), primary_key=True)
    # prro, liqpay, monopay, privat, mono
    service: Mapped[str] = mapped_column(String(8), primary_key=True)
    # id of the branch for a cash register, "" for the rest
    branch: Mapped[str] = mapped_column(String(36), primary_key=True, default="")
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    test: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # LiqPay and monopay: the bank they pay out to
    account: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    # statements: operations from this day
    since: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    # {code, text} of the last request
    error: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # what the service says about itself: number of the register, IBAN, id of the account
    info: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # cash in the drawer, as the register says
    drawer: Mapped[Decimal] = mapped_column(Money, default=0, nullable=False)
    asked_at: Mapped[Optional[datetime]] = mapped_column("askedAt", DateTime(timezone=True), nullable=True)


class CashShifts(Base):
    __tablename__ = "cash_shifts"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    opened_at: Mapped[datetime] = mapped_column("openedAt", Moment, nullable=False)
    closed_at: Mapped[Optional[datetime]] = mapped_column("closedAt", Moment, index=True, nullable=True)
    # {author, manual, at}
    closed: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # cash left in the drawer when it was closed
    drawer: Mapped[Optional[Decimal]] = mapped_column(Money, nullable=True)

    __table_args__ = (
        Index(
            "uq_cash_shifts_open", "companyId", "branchId", unique=True,
            postgresql_where=text('"closedAt" IS NULL'), sqlite_where=text('"closedAt" IS NULL'),
        ),
    )


class Receipts(Base):
    """A receipt or cash put in and taken out. The row is written before the request, so nothing issued is ever lost."""

    __tablename__ = "receipts"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # of the form; a return paid in two ways makes two receipts with one key
    key: Mapped[Optional[str]] = mapped_column(String(64), index=True, nullable=True)
    # the register does not issue a second receipt for the same tag
    tag: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    number: Mapped[Optional[str]] = mapped_column(String(64), unique=True, nullable=True)
    # sale, return, cashIn, cashOut
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    # done, error
    state: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    branch_id: Mapped[uuid.UUID] = mapped_column("branchId", Uuid, ForeignKey("branches.id"), nullable=False)
    shift_id: Mapped[Optional[uuid.UUID]] = mapped_column("shiftId", Uuid, ForeignKey("cash_shifts.id"), index=True, nullable=True)
    order_id: Mapped[Optional[uuid.UUID]] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=True)
    source_id: Mapped[Optional[uuid.UUID]] = mapped_column("sourceId", Uuid, ForeignKey("receipts.id"), index=True, nullable=True)
    method: Mapped[str] = mapped_column(String(12), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, index=True, nullable=False)
    # [{name, quantity, price, sum}] as they went to the register
    lines: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # return: [{itemId, name, quantity, sum, materials}]
    returned: Mapped[Optional[list]] = mapped_column(JSON(none_as_null=True), nullable=True)
    comment: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # {author, manual, at, reason}; `manual` once more for the filter
    posting: Mapped[dict] = mapped_column(JSON, nullable=False)
    manual: Mapped[bool] = mapped_column(Boolean, nullable=False)
    # issued in the cabinet of the register, only its number is entered here
    outside: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    error: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # [{at, author, ok}], the last one first
    attempts: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # the register has got the request and has not answered: it may have been issued
    uncertain: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    retry_at: Mapped[Optional[datetime]] = mapped_column("retryAt", Moment, index=True, nullable=True)
    # a return of money paid in BAF: the number of the old order. There was no receipt of sale here
    baf: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    send: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sent_at: Mapped[Optional[datetime]] = mapped_column("sentAt", Moment, nullable=True)
    created_at: Mapped[datetime] = mapped_column("createdAt", Moment, default=_utcnow, nullable=False)


class PaymentRefunds(Base):
    """Money of a payment given back."""

    __tablename__ = "payment_refunds"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    number: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    payment_id: Mapped[uuid.UUID] = mapped_column("paymentId", Uuid, ForeignKey("order_payments.id"), index=True, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, nullable=False)
    posting: Mapped[dict] = mapped_column(JSON, nullable=False)
