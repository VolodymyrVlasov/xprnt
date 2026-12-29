"""ТТН of Nova Poshta made in the program. A number typed by hand is only in Orders.delivery."""
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Date, DateTime, ForeignKey, Numeric, String
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin


class Shipments(TimestampMixin, Base):
    __tablename__ = "shipments"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # an order has one ТТН; a deleted one leaves only its event in the history
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", PG_UUID(as_uuid=True), ForeignKey("orders.id"), unique=True, nullable=False)
    ttn: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    # id of the document at Nova Poshta: it is changed and deleted by it
    ref: Mapped[str] = mapped_column(String(64), nullable=False)
    # the own company whose key has made it
    company_id: Mapped[uuid.UUID] = mapped_column("companyId", PG_UUID(as_uuid=True), ForeignKey("own_companies.id"), nullable=False)
    sender_name: Mapped[str] = mapped_column("senderName", String, nullable=False)
    # what was sent to Nova Poshta: schemas/shipment.py ShipmentInput
    data: Mapped[dict] = mapped_column(JSON, nullable=False)
    cost: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    eta: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    # created, sent, transit, arrived, courier, received, refused
    state: Mapped[str] = mapped_column(String(12), default="created", index=True, nullable=False)
    # the last words of Nova Poshta about the parcel and when they changed
    track: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    track_at: Mapped[Optional[datetime]] = mapped_column("trackAt", DateTime(timezone=True), nullable=True)
