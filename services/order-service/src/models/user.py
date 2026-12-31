import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database import Base
from src.models.base import TimestampMixin


class Users(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String, nullable=False)
    middlename: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    lastname: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    phone1: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    phone2: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    # an employee who does not sign in may have no e-mail
    email: Mapped[Optional[str]] = mapped_column(String, unique=True, nullable=True)
    telegram: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    role_id: Mapped[uuid.UUID] = mapped_column(
        "roleId", PG_UUID(as_uuid=True), ForeignKey("roles.id"), nullable=False
    )
    # other access rights of the same person, below the main one: ["prepress"]; read them with services/access.py::roles_of
    extra_roles: Mapped[list] = mapped_column("extraRoles", JSON, default=list, server_default="[]", nullable=False)
    team_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "teamId", PG_UUID(as_uuid=True), ForeignKey("teams.id"), nullable=True
    )
    nova_post_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        "novaPostUserId", PG_UUID(as_uuid=True), nullable=True
    )
    hashed_password: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    phone_verified: Mapped[bool] = mapped_column(
        "phoneVerified", Boolean, default=False, nullable=False, server_default="false"
    )
    google_id: Mapped[Optional[str]] = mapped_column(
        "googleId", String(128), unique=True, nullable=True
    )
    auth_provider: Mapped[str] = mapped_column(
        "authProvider", String(32), default="email", nullable=False, server_default="email"
    )
    # False: the person cannot sign in, open sessions stop working
    is_active: Mapped[bool] = mapped_column("isActive", Boolean, default=True, nullable=False, server_default="true")
    last_login_at: Mapped[Optional[datetime]] = mapped_column("lastLoginAt", DateTime(timezone=True), nullable=True)
    password_changed_at: Mapped[Optional[datetime]] = mapped_column(
        "passwordChangedAt", DateTime(timezone=True), nullable=True
    )

    # Relationships
    role: Mapped["Roles"] = relationship("Roles", foreign_keys=[role_id], lazy="selectin")  # type: ignore[name-defined]
