"""«Модулі» and the plain settings of the admin panel."""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, String, Text
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin


class Modules(TimestampMixin, Base):
    """What the admin has changed in a service module; what it is, is in panel_default.json. No row — never touched."""

    __tablename__ = "modules"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # open values next to the key: sender of SMS, Client ID, settings of the AI
    settings: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    checked_at: Mapped[Optional[datetime]] = mapped_column("checkedAt", DateTime(timezone=True), nullable=True)
    # why the last check has failed
    error: Mapped[Optional[str]] = mapped_column(String, nullable=True)


class ModuleKeys(TimestampMixin, Base):
    """Encrypted by services/vault.py. A key never leaves the server, the panel gets only its end."""

    __tablename__ = "module_keys"

    module_id: Mapped[str] = mapped_column("moduleId", String(32), primary_key=True)
    # "" — one key for the program, a company id, or "company:branch"
    scope: Mapped[str] = mapped_column(String(80), primary_key=True, default="")
    secret: Mapped[str] = mapped_column(Text, nullable=False)
    key_end: Mapped[str] = mapped_column("keyEnd", String(4), nullable=False)


class FilePrograms(TimestampMixin, Base):
    """Programs for files (module type «file»): the built-in ones and those connected by an address."""

    __tablename__ = "file_programs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String, nullable=False)
    version: Mapped[str] = mapped_column(String(32), nullable=False)
    # image, preflight, imposition, roll
    place: Mapped[str] = mapped_column(String(16), nullable=False)
    params: Mapped[list] = mapped_column(JSON, nullable=False)
    values: Mapped[dict] = mapped_column(JSON, nullable=False)
    builtin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # the address, or a word about a built-in one
    source: Mapped[str] = mapped_column(String, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False)
    answers: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    secret: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    checked_at: Mapped[Optional[datetime]] = mapped_column("checkedAt", DateTime(timezone=True), nullable=True)


class PanelSettings(TimestampMixin, Base):
    """One saved page of «Налаштування»: messages, discounts, print:{branch id}. No row — the default."""

    __tablename__ = "panel_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, nullable=False)
