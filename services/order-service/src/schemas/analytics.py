"""Contract of the reports and the dashboard (admin-v2 types/index.ts): snake_case, as the orders. Money is in ₴."""
import uuid
from decimal import Decimal
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, PlainSerializer, StringConstraints

Sum = Annotated[Decimal, PlainSerializer(float, return_type=float)]
Month = Annotated[str, StringConstraints(pattern=r"^20\d\d-(0[1-9]|1[0-2])$")]
Distribution = Literal["even", "workdays"]


class Totals(BaseModel):
    revenue: Sum = Decimal(0)
    orders: int = 0
    # 0 while there are no orders
    avg_check: Sum = Decimal(0)
    quote_requests: int = 0


class CompanyTotals(Totals):
    company_id: uuid.UUID
    name: str
    prev: Totals


class Finance(BaseModel):
    total: Totals
    prev: Totals
    by_company: list[CompanyTotals]


class CompanyRevenue(BaseModel):
    company_id: uuid.UUID
    name: str
    revenue: Sum


class MonthRevenue(BaseModel):
    month: str
    by_company: list[CompanyRevenue]


class FinanceMonths(BaseModel):
    months: list[MonthRevenue]
    unpaid: dict[str, Sum]


class RevenuePoint(BaseModel):
    # 2026-12-30, or 2026-12-30T10:00 for an hour
    date: str
    revenue: Sum
    orders: int
    # NULL — the month has no plan
    plan: Optional[Sum]


class PlanInput(BaseModel):
    month: Month
    # NULL takes the plan away
    amount: Optional[Annotated[Decimal, Field(gt=0, le=1_000_000_000, decimal_places=2, allow_inf_nan=False)]]
    distribution: Distribution


class PlanChange(BaseModel):
    id: str
    at: str
    author: str
    amount: Optional[Sum]
    distribution: Distribution


class Plan(BaseModel):
    month: str
    amount: Optional[Sum]
    distribution: Distribution
    history: list[PlanChange]


class TopRow(BaseModel):
    id: str
    name: str
    revenue: Sum
    # orders that have it
    qty: int
    # pieces in these orders
    pieces: int


class ChannelRow(BaseModel):
    channel: str
    orders: int
    revenue: Sum


class ChannelExtra(BaseModel):
    new_clients: int
    # % of the conversations that have led to an order; NULL — nothing to count from
    conversion: Optional[int]
    # % to the revenue of the compared period; NULL — it had none
    delta: Optional[float]


class ChannelWeeks(BaseModel):
    # {week, site, telegram, viber, email, offline}
    weeks: list[dict[str, str | int]]
    extra: dict[str, ChannelExtra]


class Widget(BaseModel):
    id: Literal["finance", "revenue", "top", "channels", "attention", "schedule", "schedule_week", "orders"]
    w: Literal[1, 2, 3]
    order: int = Field(ge=0, le=100)
    hidden: bool
    settings: dict[str, str | int | bool | None] = Field(default={}, max_length=20)


class Layout(BaseModel):
    widgets: list[Widget] = Field(max_length=20)
