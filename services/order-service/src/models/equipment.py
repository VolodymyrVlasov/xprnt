"""«Обладнання»: machines with their options and prices, the folders of the journal, breakdowns and uploaded files."""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import BigInteger, DateTime, Float, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin, _utcnow

# money is counted in floats, exactly as the admin panel and calculator-service do
Money = Numeric(14, 6, asdecimal=False)


class EquipmentFolders(TimestampMixin, Base):
    """Folders only sort the journal and never affect any logic."""

    __tablename__ = "equipment_folders"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    parent_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "parentId", PG_UUID(as_uuid=True), ForeignKey("equipment_folders.id"), nullable=True
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class Equipment(TimestampMixin, Base):
    __tablename__ = "equipment"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String, nullable=False)
    short_name: Mapped[str] = mapped_column("shortName", String(10), default="", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    branch_id: Mapped[uuid.UUID] = mapped_column(
        "branchId", PG_UUID(as_uuid=True), ForeignKey("branches.id"), nullable=False
    )
    folder_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "folderId", PG_UUID(as_uuid=True), ForeignKey("equipment_folders.id"), nullable=True
    )
    image_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "imageId", PG_UUID(as_uuid=True), ForeignKey("stored_files.id"), nullable=True
    )
    icon: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    carrier: Mapped[str] = mapped_column(String(8), nullable=False)
    min_w: Mapped[Optional[float]] = mapped_column("minW", Float, nullable=True)
    min_h: Mapped[Optional[float]] = mapped_column("minH", Float, nullable=True)
    max_w: Mapped[Optional[float]] = mapped_column("maxW", Float, nullable=True)
    max_h: Mapped[Optional[float]] = mapped_column("maxH", Float, nullable=True)
    roll_min_w: Mapped[Optional[float]] = mapped_column("rollMinW", Float, nullable=True)
    roll_max_w: Mapped[Optional[float]] = mapped_column("rollMaxW", Float, nullable=True)
    # {top, bottom, left, right}
    margins: Mapped[dict] = mapped_column(JSON, nullable=False)
    # [{maxLengthMm, units}], ascending
    length_units: Mapped[list] = mapped_column("lengthUnits", JSON, default=list, nullable=False)
    unit: Mapped[str] = mapped_column(String, default="", nullable=False)
    amort_cost: Mapped[Optional[float]] = mapped_column("amortCost", Money, nullable=True)
    amort_currency: Mapped[str] = mapped_column("amortCurrency", String(3), default="EUR", nullable=False)
    amort_units: Mapped[Optional[float]] = mapped_column("amortUnits", Float, nullable=True)
    # EquipmentOption of schemas/equipment.py; the order is the priority, the nomenclature refers to the ids
    options: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    training_materials: Mapped[list] = mapped_column("trainingMaterials", JSON, default=list, nullable=False)
    # set only by the events
    status: Mapped[str] = mapped_column(String(16), default="working", nullable=False)


class EquipmentEvents(Base):
    __tablename__ = "equipment_events"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    equipment_id: Mapped[uuid.UUID] = mapped_column(
        "equipmentId", PG_UUID(as_uuid=True), ForeignKey("equipment.id"), index=True, nullable=False
    )
    # breakdown, restored, moved
    type: Mapped[str] = mapped_column(String(16), nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False)
    # [{id, name}]
    photos: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    repair_cost: Mapped[Optional[float]] = mapped_column("repairCost", Money, nullable=True)
    currency: Mapped[Optional[str]] = mapped_column(String(3), nullable=True)
    repair_cost_uah: Mapped[Optional[float]] = mapped_column("repairCostUah", Money, nullable=True)
    # text until the orders are on the new backend
    order_id: Mapped[Optional[str]] = mapped_column("orderId", String(64), nullable=True)
    order_item_id: Mapped[Optional[str]] = mapped_column("orderItemId", String(64), nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)


class StoredFiles(Base):
    """Pictures, photos and training files; the bytes are in FILES_DIR under the id."""

    __tablename__ = "stored_files"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String, nullable=False)
    type: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    # NULL — a client has sent it
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column("userId", PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column("createdAt", DateTime(timezone=True), default=_utcnow, nullable=False)
