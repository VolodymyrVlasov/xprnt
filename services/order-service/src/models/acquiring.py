"""Online payment: links of LiqPay and monopay, and the money they were asked to give back."""
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import _utcnow
from src.models.order import Money, Moment, Uuid


class PaymentLinks(Base):
    __tablename__ = "payment_links"

    # it is the number of the order for the service
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    # whose key it was made with
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", Uuid, ForeignKey("own_companies.id"), nullable=False)
    # liqpay, monopay
    service: Mapped[str] = mapped_column(String(8), nullable=False)
    # monopay: invoiceId
    external_id: Mapped[Optional[str]] = mapped_column("externalId", String(128), index=True, nullable=True)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    # open, paid, closed
    state: Mapped[str] = mapped_column(String(8), nullable=False)
    created_at: Mapped[datetime] = mapped_column("createdAt", Moment, default=_utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column("expiresAt", Moment, nullable=False)
    # when the service is asked about it again
    next_at: Mapped[Optional[datetime]] = mapped_column("nextAt", Moment, index=True, nullable=True)
    payment_id: Mapped[Optional[uuid.UUID]] = mapped_column("paymentId", Uuid, ForeignKey("order_payments.id"), index=True, nullable=True)
    # of the card, for the receipt: rrn, auth_code, cardmask, paysys, bank_name, term_id
    details: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)


class GatewayRefunds(Base):
    """Written before the request: money is never asked back twice."""

    __tablename__ = "gateway_refunds"

    # extRef of monopay
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    link_id: Mapped[uuid.UUID] = mapped_column("linkId", Uuid, ForeignKey("payment_links.id"), index=True, nullable=False)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    # asked — there is no answer yet, done, failed
    state: Mapped[str] = mapped_column(String(8), nullable=False)
    # the return of the order is written down
    recorded: Mapped[bool] = mapped_column(Boolean, default=False, index=True, nullable=False)
    # the form of the return: it is finished with it when the answer comes late
    form: Mapped[dict] = mapped_column(JSON, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[datetime] = mapped_column("createdAt", Moment, default=_utcnow, nullable=False)
