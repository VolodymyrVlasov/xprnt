"""«Банк»: operations of the statements and the orders they pay for."""
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database import Base
from src.models.base import TimestampMixin
from src.models.order import Money, Moment, Uuid


class BankOperations(TimestampMixin, Base):
    __tablename__ = "bank_operations"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # id of the bank: an operation is loaded once; `manual-…` until the statement has it
    external_id: Mapped[str] = mapped_column("externalId", String(128), nullable=False)
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    # privat, mono
    bank: Mapped[str] = mapped_column(String(8), nullable=False)
    # as it is named in the connection
    account: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    document_no: Mapped[str] = mapped_column("documentNo", String(64), default="", nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, index=True, nullable=False)
    party: Mapped[str] = mapped_column(String, default="", nullable=False)
    party_code: Mapped[Optional[str]] = mapped_column("partyCode", String(32), nullable=True)
    party_iban: Mapped[Optional[str]] = mapped_column("partyIban", String(40), nullable=True)
    purpose: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # negative: the money went out
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    # the account of a currency: `amount` is the hryvnia equivalent the bank gives, here is what has come
    currency: Mapped[str] = mapped_column(String(3), default="UAH", server_default="UAH", nullable=False)
    foreign_amount: Mapped[Optional[Decimal]] = mapped_column("foreignAmount", Money, nullable=True)
    # income, payout, expense, refund
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    # {author, manual, at} — entered by hand
    manual: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    # prepared in «Повернути»: [{amount, iban, purpose, reason, posting, operationId}]
    refunds: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # follow from the allocations and the refunds, kept for the filters: `state` is new, done, over or the kind
    left: Mapped[Decimal] = mapped_column(Money, default=0, nullable=False)
    state: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    by_hand: Mapped[bool] = mapped_column("byHand", Boolean, default=False, nullable=False)

    allocations: Mapped[list["BankAllocations"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="BankAllocations.position"
    )

    __table_args__ = (UniqueConstraint("companyId", "externalId"),)


class BankAllocations(Base):
    __tablename__ = "bank_allocations"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    operation_id: Mapped[uuid.UUID] = mapped_column("operationId", Uuid, ForeignKey("bank_operations.id"), index=True, nullable=False)
    position: Mapped[int] = mapped_column(nullable=False)
    # an order, or a super-order with its payment
    order_id: Mapped[Optional[uuid.UUID]] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=True)
    super_order: Mapped[Optional[str]] = mapped_column("superOrder", String(16), ForeignKey("super_orders.number"), index=True, nullable=True)
    # as it was: the number of an order does not change
    number: Mapped[str] = mapped_column(String(32), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    payment_id: Mapped[Optional[uuid.UUID]] = mapped_column("paymentId", Uuid, ForeignKey("order_payments.id"), nullable=True)
    super_payment_id: Mapped[Optional[uuid.UUID]] = mapped_column("superPaymentId", Uuid, ForeignKey("super_order_payments.id"), nullable=True)
    posting: Mapped[dict] = mapped_column(JSON, nullable=False)
