"""«Номенклатура»: folders → groups → positions. The old `categories`, `products`, `prices` belong to the old cart and orders."""
import uuid
from datetime import date
from typing import Optional

from sqlalchemy import Boolean, Date, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin
from src.models.equipment import Money

NullJSON = JSON(none_as_null=True)


class NomNodes(TimestampMixin, Base):
    """The tree: folders for navigation and groups with the rules of prices."""

    __tablename__ = "nom_nodes"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    parent_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "parentId", PG_UUID(as_uuid=True), ForeignKey("nom_nodes.id"), nullable=True
    )
    # folder, group
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class NomGroups(TimestampMixin, Base):
    """What a node of the kind «group» gives its positions."""

    __tablename__ = "nom_groups"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("nom_nodes.id"), primary_key=True)
    unit: Mapped[str] = mapped_column(String(8), default="sheet", nullable=False)
    # [{from, tiers: [{mult, round} × 11]}], ascending; the last one is what the panel edits, it may start in the future
    tier_versions: Mapped[list] = mapped_column("tierVersions", JSON, nullable=False)
    # {print: [{equipmentId, modes}], cut: […], coatings: [{groupId, variants}]}; the order is the priority
    finishing: Mapped[dict] = mapped_column(JSON, nullable=False)
    roll: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    dry_hours: Mapped[float] = mapped_column("dryHours", Float, default=0, nullable=False)
    options: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # names of the characteristics the positions are picked by: «Колір», «Розмір»
    attributes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    swatches: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # coatings: sides covered by one price
    sides: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # works: nothing lies on a shelf
    service: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class NomItems(TimestampMixin, Base):
    __tablename__ = "nom_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    group_id: Mapped[uuid.UUID] = mapped_column(
        "groupId", PG_UUID(as_uuid=True), ForeignKey("nom_groups.id"), index=True, nullable=False
    )
    supplier_id: Mapped[Optional[str]] = mapped_column(
        "supplierId", String(64), ForeignKey("dictionary_rows.id"), nullable=True
    )
    article: Mapped[str] = mapped_column(String, default="", nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    short_name: Mapped[str] = mapped_column("shortName", String, default="", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    carrier: Mapped[str] = mapped_column(String(8), nullable=False)
    cost: Mapped[float] = mapped_column(Money, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    # NULL here and below — as in the group
    tiers: Mapped[Optional[list]] = mapped_column(NullJSON, nullable=True)
    finishing: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    roll: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    dry_hours: Mapped[Optional[float]] = mapped_column("dryHours", Float, nullable=True)
    # [{id, w, h}], [{id, width, lengthM}]; what lies on the shelves is in models/stock.py;
    # old rows still have `stock` and `restMp` of before «Склад», nobody reads them
    sizes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    roll_widths: Mapped[list] = mapped_column("rollWidths", JSON, default=list, nullable=False)
    under_order: Mapped[bool] = mapped_column("underOrder", Boolean, default=False, nullable=False)
    thickness: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    attributes: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    cup: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    customer_owned: Mapped[bool] = mapped_column("customerOwned", Boolean, default=False, nullable=False)
    baf_code: Mapped[Optional[str]] = mapped_column("bafCode", String(64), nullable=True)


class NomPrices(TimestampMixin, Base):
    """History of the prices of a position. Written by services/nomenclature.py::reprice, never by hand."""

    __tablename__ = "nom_prices"
    __table_args__ = (UniqueConstraint("itemId", "from", name="uq_nom_prices_item_from"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item_id: Mapped[int] = mapped_column("itemId", Integer, ForeignKey("nom_items.id"), nullable=False)
    from_: Mapped[date] = mapped_column("from", Date, nullable=False)
    cost: Mapped[float] = mapped_column(Money, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    cost_uah: Mapped[float] = mapped_column("costUah", Float, nullable=False)
    # ₴ on the 11 tiers
    prices: Mapped[list] = mapped_column(JSON, nullable=False)
