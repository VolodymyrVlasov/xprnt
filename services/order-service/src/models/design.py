"""Product Designer and «Лекала»: designs, the pictures laid on them and the measurements of the shirts."""
import uuid
from typing import Optional

from sqlalchemy import Boolean, Float, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin

Uuid = PG_UUID(as_uuid=True)
NullJSON = JSON(none_as_null=True)


class DesignFiles(TimestampMixin, Base):
    """An uploaded picture, or what a module has made of it.

    `id` is not the id of a stored file: the panel gets only the address of the small preview, the original is
    given to the staff by /designs/files/{id}/original.
    """

    __tablename__ = "design_files"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    original_id: Mapped[uuid.UUID] = mapped_column("originalId", Uuid, ForeignKey("stored_files.id"), nullable=False)
    preview_id: Mapped[uuid.UUID] = mapped_column("previewId", Uuid, ForeignKey("stored_files.id"), index=True, nullable=False)
    # the picture a module has worked on
    source_id: Mapped[Optional[uuid.UUID]] = mapped_column("sourceId", Uuid, ForeignKey("design_files.id"), index=True, nullable=True)
    # its module, version and values: {module, version, values}
    made_by: Mapped[Optional[dict]] = mapped_column("madeBy", NullJSON, nullable=True)
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column("userId", Uuid, ForeignKey("users.id"), index=True, nullable=True)
    # png, jpg, pdf, svg
    format: Mapped[str] = mapped_column(String(8), nullable=False)
    # empty for a vector file
    px_w: Mapped[Optional[int]] = mapped_column("pxW", Integer, nullable=True)
    px_h: Mapped[Optional[int]] = mapped_column("pxH", Integer, nullable=True)
    # own size of a vector file
    w_mm: Mapped[Optional[float]] = mapped_column("wMm", Float, nullable=True)
    h_mm: Mapped[Optional[float]] = mapped_column("hMm", Float, nullable=True)
    # {colorModel, pages, empty, warnings}: read once, when the file comes
    facts: Mapped[dict] = mapped_column(JSON, nullable=False)


class Designs(TimestampMixin, Base):
    """The instruction: which files and texts lie where. The id is given by the editor."""

    __tablename__ = "designs"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column("userId", Uuid, ForeignKey("users.id"), index=True, nullable=True)
    sides: Mapped[dict] = mapped_column(JSON, nullable=False)
    edges: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    # sold in an order: it does not change any more, a change makes a new design
    sold: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class GarmentTemplates(TimestampMixin, Base):
    __tablename__ = "garment_templates"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(300), unique=True, nullable=False)
    group_id: Mapped[uuid.UUID] = mapped_column("groupId", Uuid, ForeignKey("nom_groups.id"), index=True, nullable=False)
    # values of the characteristics of the group the template belongs to
    attributes: Mapped[dict] = mapped_column(JSON, nullable=False)
    # round, v
    neck: Mapped[str] = mapped_column(String(8), nullable=False)
    # straight, waist
    fit: Mapped[str] = mapped_column(String(8), nullable=False)
    # millimetres, small to large
    sizes: Mapped[list] = mapped_column(JSON, nullable=False)
    # side → {url, name, pxW, pxH, size, marks, placed, label}
    photos: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    # side → mark → per cent; imported before the photo
    points: Mapped[Optional[dict]] = mapped_column(NullJSON, nullable=True)
    updated_by: Mapped[str] = mapped_column("updatedBy", String, nullable=False)
