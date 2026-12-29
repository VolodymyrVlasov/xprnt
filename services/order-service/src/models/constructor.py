"""«Конструктор виробів»: what the calculators are made of. The old `products` belong to the old cart and orders."""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin, _utcnow


class ConstructorProducts(TimestampMixin, Base):
    __tablename__ = "constructor_products"
    __table_args__ = (UniqueConstraint("categoryId", "nameKey", name="uq_constructor_products_category_name"),)

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String, nullable=False)
    # the name in small letters: it is unique in the category
    name_key: Mapped[str] = mapped_column("nameKey", String, nullable=False)
    # id of product_templates.json, as the template
    category_id: Mapped[str] = mapped_column("categoryId", String(64), nullable=False)
    template_key: Mapped[str] = mapped_column("templateKey", String(16), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # draft, enabled, disabled
    status: Mapped[str] = mapped_column(String(16), default="draft", nullable=False)
    image_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "imageId", PG_UUID(as_uuid=True), ForeignKey("stored_files.id"), nullable=True
    )
    icon: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    # Param[], Calculation, Tech, ProductView of admin-v2 features/constructor/types.ts; the order of params is the order
    # of the fields. calculator-service checks them before the product is switched on
    params: Mapped[list] = mapped_column(JSON, nullable=False)
    calculation: Mapped[dict] = mapped_column(JSON, nullable=False)
    tech: Mapped[dict] = mapped_column(JSON, nullable=False)
    view: Mapped[dict] = mapped_column(JSON, nullable=False)
    updated_by: Mapped[str] = mapped_column("updatedBy", String, nullable=False)


class ConstructorEvents(Base):
    """«Хронологія змін» of a product."""

    __tablename__ = "constructor_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    product_id: Mapped[uuid.UUID] = mapped_column(
        "productId", PG_UUID(as_uuid=True), ForeignKey("constructor_products.id"), index=True, nullable=False
    )
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    text: Mapped[str] = mapped_column(String, nullable=False)
    # ProductChange[]: services/product_history.py
    changes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
