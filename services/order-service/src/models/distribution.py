"""«Розподіл коштів»: saved distributions of a week and the obligations they are made of. The partners, their accounts
and the payees are one row of panel_settings, `finance`."""
import uuid
from datetime import date, datetime
from typing import Optional

from sqlalchemy import Date, String
from sqlalchemy.dialects.postgresql import JSON
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.models.base import TimestampMixin
from src.models.order import Moment, Uuid


class FundDistributions(TimestampMixin, Base):
    __tablename__ = "fund_distributions"

    # given by the panel: a repeated request does not make a second one
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    day: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    version: Mapped[int] = mapped_column(nullable=False)
    # what was entered, with the names and the shares of that day, and what was counted from it
    input: Mapped[dict] = mapped_column(JSON, nullable=False)
    result: Mapped[dict] = mapped_column(JSON, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    sent_at: Mapped[Optional[datetime]] = mapped_column("sentAt", Moment, nullable=True)


class FundObligations(TimestampMixin, Base):
    """What was paid is not here: it is counted from the distributions."""

    __tablename__ = "fund_obligations"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, nullable=False)
