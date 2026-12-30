"""«Аналітика» and the layout of the dashboard. All the numbers need the right «Фінансові дані»."""
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.user import Users
from src.schemas.analytics import ChannelRow, ChannelWeeks, Finance, FinanceMonths, Layout, Month, Plan, PlanInput, RevenuePoint, TopRow
from src.services import analytics, dashboard
from src.services.access import STAFF_ROLES
from src.services.analytics import Period, Scope
from src.services.rights import require_right
from src.services.staff import scope_of

router = APIRouter(tags=["analytics"])
finance_only = require_right("fin:finance")
staff_only = require_role(*STAFF_ROLES)
Metric = Literal["revenue", "qty", "orders"]


async def scope(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(finance_only)) -> Scope:
    return await analytics.scope_for(db, await scope_of(db, user, request))


def dates(first: date = Query(alias="from"), last: date = Query(alias="to")) -> Period:
    return analytics.period(first, last)


def compared(first: date = Query(alias="compare_from"), last: date = Query(alias="compare_to")) -> Period:
    return analytics.period(first, last)


@router.get("/analytics/finance", response_model=Finance)
async def finance(p: Period = Depends(dates), prev: Period = Depends(compared), s: Scope = Depends(scope), db: AsyncSession = Depends(get_db)):
    return await analytics.finance(db, s, p, prev)


@router.get("/analytics/finance/monthly", response_model=FinanceMonths)
async def finance_monthly(
    year: int = Query(ge=2000, le=2100), to: date = Query(), s: Scope = Depends(scope), db: AsyncSession = Depends(get_db)
):
    return await analytics.finance_months(db, s, year, to)


@router.get("/analytics/revenue/daily", response_model=list[RevenuePoint])
async def revenue(
    group: Literal["hour", "day", "month"] = "day", p: Period = Depends(dates), s: Scope = Depends(scope), db: AsyncSession = Depends(get_db)
):
    return await analytics.revenue(db, s, p, group)


@router.get("/analytics/plan", response_model=Plan)
async def get_plan(month: Month, s: Scope = Depends(scope), db: AsyncSession = Depends(get_db)):
    return await analytics.plan(db, s, month)


@router.put("/analytics/plan", response_model=Plan)
async def put_plan(body: PlanInput, s: Scope = Depends(scope), db: AsyncSession = Depends(get_db), user: Users = Depends(finance_only)):
    return await analytics.save_plan(db, user, s, body)


@router.get("/analytics/categories/top", response_model=list[TopRow])
async def categories(
    metric: Metric = "revenue", limit: int = Query(5, ge=1, le=100), rest: bool = False,
    p: Period = Depends(dates), s: Scope = Depends(scope), db: AsyncSession = Depends(get_db),
):
    return await analytics.categories(db, s, p, metric, limit, rest)


@router.get("/analytics/categories/{category}/products/top", response_model=list[TopRow])
async def products(
    category: str, metric: Metric = "revenue", limit: int = Query(5, ge=1, le=100),
    p: Period = Depends(dates), s: Scope = Depends(scope), db: AsyncSession = Depends(get_db),
):
    return await analytics.products(db, s, p, category, metric, limit)


@router.get("/analytics/channels", response_model=list[ChannelRow])
async def channels(p: Period = Depends(dates), s: Scope = Depends(scope), db: AsyncSession = Depends(get_db)):
    return await analytics.channels(db, s, p)


@router.get("/analytics/channels/weekly", response_model=ChannelWeeks)
async def channel_weeks(
    p: Period = Depends(dates), prev: Period = Depends(compared), s: Scope = Depends(scope), db: AsyncSession = Depends(get_db)
):
    return await analytics.channel_weeks(db, s, p, prev)


@router.get("/users/me/dashboard", response_model=Layout)
async def get_layout(db: AsyncSession = Depends(get_db), user: Users = Depends(staff_only)):
    return await dashboard.layout(db, user)


@router.put("/users/me/dashboard", response_model=Layout)
async def put_layout(body: Layout, db: AsyncSession = Depends(get_db), user: Users = Depends(staff_only)):
    return await dashboard.save_layout(db, user, body)


@router.delete("/users/me/dashboard", response_model=Layout)
async def delete_layout(db: AsyncSession = Depends(get_db), user: Users = Depends(staff_only)):
    return await dashboard.reset_layout(db, user)
