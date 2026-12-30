"""What the reports and the dashboard keep; the numbers themselves are always counted from the orders and their money."""
import uuid
from decimal import Decimal
from typing import Optional

from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin
from src.models.order import Money, Uuid


class RevenuePlans(TimestampMixin, Base):
    """«План доходу» of a month."""

    __tablename__ = "revenue_plans"

    # 2026-12
    month: Mapped[str] = mapped_column(String(7), primary_key=True)
    # id of a branch, "" — the plan of all the branches together
    branch: Mapped[str] = mapped_column(String(36), primary_key=True, default="")
    # NULL — taken away, the history stays
    amount: Mapped[Optional[Decimal]] = mapped_column(Money, nullable=True)
    # even — by the days of the month, workdays — by the working days of the branch
    distribution: Mapped[str] = mapped_column(String(8), nullable=False)
    # [{id, at, author, amount, distribution}], the last one first
    history: Mapped[list] = mapped_column(JSON, default=list, nullable=False)


class DashboardViews(TimestampMixin, Base):
    """The dashboard as a person has set it. No row — the default of the role."""

    __tablename__ = "dashboard_views"

    user_id: Mapped[uuid.UUID] = mapped_column("userId", Uuid, ForeignKey("users.id"), primary_key=True)
    widgets: Mapped[list] = mapped_column(JSON, nullable=False)
