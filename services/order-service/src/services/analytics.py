"""«Аналітика»: every number is counted from the orders and their money, nothing is stored.

Revenue is the money received without the money returned, by the day of the payment and of the return: the same as the
income of «Компанії» and the operations of «Каса» and «Банк». An order is counted once, on the day of its first payment;
canceled, returned and fully refunded ones are not. It belongs to the branch that accepts it, so the branches together
give the whole.
"""
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Any, Iterable, Optional

from sqlalchemy import ColumnElement, Subquery, and_, case, distinct, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.analytics import RevenuePlans
from src.models.chat import ChatIdentities, ChatMessages, Chats
from src.models.constructor import ConstructorProducts
from src.models.money import PaymentRefunds, Receipts
from src.models.order import OrderItems, OrderPayments, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.analytics import (
    ChannelExtra, ChannelRow, ChannelWeeks, CompanyRevenue, CompanyTotals, Finance, FinanceMonths, MonthRevenue, Plan,
    PlanInput, RevenuePoint, TopRow, Totals,
)
from src.services.access import aware, full_name, utcnow
from src.services.constructor import CATEGORIES
from src.services.order_base import cents, own_companies, short_name, split_sum
from src.services.order_states import DEAD, QUOTES
from src.services.staff import KYIV, all_branches, bad, conflict, today
from src.services.work_hours import to_min

ZERO = Decimal(0)
CHANNELS = ("site", "telegram", "viber", "email", "offline")
# in the reports, the last row of a long list
REST = "other"
# lines without a product of the constructor, or with a deleted one
NO_CATEGORY = "none"
WEEKS = 8
LIVE = OrderPayments.canceled.is_(None)


@dataclass(frozen=True)
class Period:
    """Whole days of Kyiv, both ends included."""

    first: date
    last: date

    @property
    def start(self) -> datetime:
        return midnight(self.first)

    @property
    def end(self) -> datetime:
        return midnight(self.last + timedelta(days=1))

    def days(self) -> list[date]:
        return [self.first + timedelta(days=n) for n in range((self.last - self.first).days + 1)]


def midnight(day: date) -> datetime:
    return datetime.combine(day, time(), KYIV).astimezone(timezone.utc)


def period(first: date, last: date) -> Period:
    if last < first or (last - first).days > 3660 or first.year < 2000:
        raise bad("Перевірте період")
    return Period(first, last)


def month_of(month: str) -> Period:
    first = date.fromisoformat(f"{month}-01")
    return Period(first, (first + timedelta(days=32)).replace(day=1) - timedelta(days=1))


def local(at: datetime) -> datetime:
    return aware(at).astimezone(KYIV)


@dataclass(frozen=True)
class Scope:
    """Branches of the request; `ids` is empty when it is all of them."""

    ids: tuple[uuid.UUID, ...] = ()

    @property
    def orders(self) -> ColumnElement[bool]:
        return Orders.branch_id.in_(self.ids) if self.ids else Orders.id.is_not(None)

    @property
    def plan_key(self) -> str:
        return str(self.ids[0]) if self.ids else ""


async def scope_for(db: AsyncSession, chosen: list[str]) -> Scope:
    whole = len(chosen) == len(await all_branches(db))
    return Scope() if whole else Scope(tuple(uuid.UUID(i) for i in chosen))


# ---------------------------------------------------------------- the two sources: money and sold orders

@dataclass(frozen=True)
class Flow:
    """A payment, or a return with a minus."""

    at: datetime
    amount: Decimal
    order_id: uuid.UUID
    company_id: uuid.UUID
    channel: str
    refund: bool


async def flows(db: AsyncSession, scope: Scope, p: Period) -> list[Flow]:
    who = (OrderPayments.order_id, OrderPayments.company_id, Orders.channel)
    paid = select(OrderPayments.at, OrderPayments.amount, *who).join(Orders, Orders.id == OrderPayments.order_id)
    paid = paid.where(LIVE, scope.orders, OrderPayments.at >= p.start, OrderPayments.at < p.end)
    back = select(PaymentRefunds.at, PaymentRefunds.amount, *who).join(OrderPayments, OrderPayments.id == PaymentRefunds.payment_id)
    back = back.join(Orders, Orders.id == OrderPayments.order_id)
    back = back.where(LIVE, scope.orders, PaymentRefunds.at >= p.start, PaymentRefunds.at < p.end)
    out = [Flow(local(at), cents(x), *rest, refund=False) for at, x, *rest in (await db.execute(paid)).all()]
    return out + [Flow(local(at), -cents(x), *rest, refund=True) for at, x, *rest in (await db.execute(back)).all()]


def sold() -> Subquery:
    """Orders with money and the moment of the first payment."""
    first = select(OrderPayments.order_id, func.min(OrderPayments.at).label("at")).where(LIVE).group_by(OrderPayments.order_id).subquery()
    q = select(
        Orders.id, Orders.company_id.label("company_id"), Orders.channel, Orders.branch_id.label("branch_id"),
        func.coalesce(Orders.payer_id, Orders.contact_id).label("client_id"), first.c.at,
    ).join(first, first.c.order_id == Orders.id)
    return q.where(Orders.status.not_in(DEAD), Orders.payment_status != "refunded").subquery()


def _sold_in(s: Subquery, scope: Scope, p: Period) -> ColumnElement[bool]:
    where = and_(s.c.at >= p.start, s.c.at < p.end)
    return and_(where, s.c.branch_id.in_(scope.ids)) if scope.ids else where


def sold_orders(p: tuple[Optional[datetime], Optional[datetime]]) -> ColumnElement[bool]:
    """The same orders for the journal: a number in a report opens exactly what it was counted from."""
    s = sold()
    q = select(s.c.id)
    if p[0]:
        q = q.where(s.c.at >= p[0])
    if p[1]:
        q = q.where(s.c.at < p[1])
    return Orders.id.in_(q)


async def sold_moments(db: AsyncSession, scope: Scope, p: Period) -> list[tuple[datetime, str]]:
    s = sold()
    rows = await db.execute(select(s.c.at, s.c.channel).where(_sold_in(s, scope, p)))
    return [(local(at), channel) for at, channel in rows.all()]


# ---------------------------------------------------------------- «Фінанси»

def _totals(revenue: Decimal, orders: int, quotes: int) -> Totals:
    return Totals(revenue=revenue, orders=orders, avg_check=cents(revenue / orders) if orders else ZERO, quote_requests=quotes)


async def _by_company(db: AsyncSession, scope: Scope, p: Period) -> dict[uuid.UUID, Totals]:
    money: dict[uuid.UUID, Decimal] = defaultdict(lambda: ZERO)
    for f in await flows(db, scope, p):
        money[f.company_id] += f.amount
    s = sold()
    q = select(s.c.company_id, func.count()).where(_sold_in(s, scope, p)).group_by(s.c.company_id)
    orders = dict((await db.execute(q)).tuples().all())
    # a calculation nobody has turned into an order
    asked = or_(Orders.status.in_(QUOTES), and_(Orders.status == "canceled", Orders.canceled_from.in_(QUOTES)))
    q = select(Orders.company_id, func.count()).where(asked, scope.orders, Orders.created_at >= p.start, Orders.created_at < p.end)
    quotes = dict((await db.execute(q.group_by(Orders.company_id))).tuples().all())
    return {i: _totals(money[i], orders.get(i, 0), quotes.get(i, 0)) for i in {*money, *orders, *quotes}}


def _sum(rows: Iterable[Totals]) -> Totals:
    rows = list(rows)
    return _totals(sum((r.revenue for r in rows), ZERO), sum(r.orders for r in rows), sum(r.quote_requests for r in rows))


async def finance(db: AsyncSession, scope: Scope, p: Period, prev: Period) -> Finance:
    now, was = await _by_company(db, scope, p), await _by_company(db, scope, prev)
    return Finance(
        total=_sum(now.values()),
        prev=_sum(was.values()),
        by_company=[
            CompanyTotals(company_id=c.id, name=short_name(c), prev=was.get(c.id, Totals()), **now.get(c.id, Totals()).model_dump())
            for c in await own_companies(db)
        ],
    )


async def _unpaid(db: AsyncSession, scope: Scope, till: datetime) -> dict[uuid.UUID, Decimal]:
    """What the clients owed at that moment for the orders that are alive now; an unfinished calculation is not a debt."""
    got = select(OrderPayments.order_id, func.sum(OrderPayments.amount).label("sum")).where(LIVE, OrderPayments.at < till)
    paid = got.group_by(OrderPayments.order_id).subquery()
    left = Orders.total - func.coalesce(paid.c.sum, 0) - Orders.baf_paid
    q = select(Orders.company_id, func.sum(case((left > 0, left), else_=0))).outerjoin(paid, paid.c.order_id == Orders.id)
    q = q.where(scope.orders, Orders.created_at < till, Orders.status.not_in((*DEAD, *QUOTES))).group_by(Orders.company_id)
    return {i: cents(x) for i, x in (await db.execute(q)).tuples().all()}


async def finance_months(db: AsyncSession, scope: Scope, year: int, till: date) -> FinanceMonths:
    """Months of the year up to now, and the debts at the end of the day `till`."""
    now = today()
    last = date(year, 12, 31) if year < now.year else now
    months = range(1, last.month + 1) if year <= now.year else ()
    companies: list[OwnCompanies] = await own_companies(db)
    money: dict[tuple[int, uuid.UUID], Decimal] = defaultdict(lambda: ZERO)
    for f in await flows(db, scope, period(date(year, 1, 1), date(year, 12, 31))):
        money[f.at.month, f.company_id] += f.amount
    unpaid = await _unpaid(db, scope, midnight(till + timedelta(days=1)))
    return FinanceMonths(
        months=[
            MonthRevenue(
                month=f"{year}-{m:02d}",
                by_company=[CompanyRevenue(company_id=c.id, name=short_name(c), revenue=money[m, c.id]) for c in companies],
            )
            for m in months
        ],
        unpaid={str(c.id): unpaid.get(c.id, ZERO) for c in companies},
    )


# ---------------------------------------------------------------- «Дохід по днях»

async def _hours(db: AsyncSession, scope: Scope) -> tuple[set[int], range]:
    """Working days of the week and the hours the branches are open."""
    rows = [b.hours for b in await all_branches(db) if not scope.ids or b.id in scope.ids]
    first = min(to_min(h["start"]) for h in rows) // 60
    last = max(-(-to_min(h["end"]) // 60) for h in rows)
    return {d for h in rows for d in h["days"]}, range(first, last)


async def _plans(db: AsyncSession, scope: Scope, months: Iterable[str]) -> dict[str, RevenuePlans]:
    q = select(RevenuePlans).where(RevenuePlans.month.in_(set(months)), RevenuePlans.branch == scope.plan_key)
    return {r.month: r for r in (await db.execute(q)).scalars() if r.amount is not None}


def _plan_of(day: date, plans: dict[str, RevenuePlans], open_days: set[int]) -> Optional[Decimal]:
    month = day.isoformat()[:7]
    plan = plans.get(month)
    if not plan:
        return None
    days = month_of(month).days()
    if plan.distribution == "workdays":
        days = [d for d in days if d.isoweekday() in open_days]
        if day not in days:
            return ZERO
    return Decimal(plan.amount) / len(days)


async def revenue(db: AsyncSession, scope: Scope, p: Period, group: str) -> list[RevenuePoint]:
    """The sum of the points is the revenue of the period, whatever they are grouped by; `month` gives the whole year."""
    if group == "month":
        p = period(date(p.first.year, 1, 1), date(p.first.year, 12, 31))
    if group == "hour" and p.first != p.last:
        raise bad("По годинах можна показати лише один день")
    key = {"hour": lambda at: f"{at:%Y-%m-%dT%H}:00", "day": lambda at: f"{at:%Y-%m-%d}", "month": lambda at: f"{at:%Y-%m}-01"}[group]
    money: dict[str, Decimal] = defaultdict(lambda: ZERO)
    orders: dict[str, int] = defaultdict(int)
    for f in await flows(db, scope, p):
        money[key(f.at)] += f.amount
    for at, _ in await sold_moments(db, scope, p):
        orders[key(at)] += 1
    open_days, hours = await _hours(db, scope)
    plans = await _plans(db, scope, {f"{d:%Y-%m}" for d in p.days()})
    if group == "month":
        points = {f"{p.first.year}-{m:02d}-01": None for m in range(1, 13)}
        points = {k: plan.amount if (plan := plans.get(k[:7])) else None for k in points}
    elif group == "hour":
        # money may come at night: such an hour is shown too, without a plan
        found = [int(k[11:13]) for k in (*money, *orders)]
        shown = range(min([hours.start, *found]), max([hours.stop, *(h + 1 for h in found)]))
        day = _plan_of(p.first, plans, open_days)
        points = {f"{p.first}T{h:02d}:00": day and (day / len(hours) if h in hours else ZERO) for h in shown}
    else:
        points = {d.isoformat(): _plan_of(d, plans, open_days) for d in p.days()}
    return [RevenuePoint(date=k, revenue=money[k], orders=orders[k], plan=None if x is None else cents(x)) for k, x in points.items()]


def _plan_out(month: str, row: Optional[RevenuePlans]) -> Plan:
    if not row:
        return Plan(month=month, amount=None, distribution="even", history=[])
    return Plan(month=month, amount=row.amount, distribution=row.distribution, history=row.history)


async def plan(db: AsyncSession, scope: Scope, month: str) -> Plan:
    return _plan_out(month, await db.get(RevenuePlans, (month, scope.plan_key)))


async def save_plan(db: AsyncSession, user: Users, scope: Scope, b: PlanInput) -> Plan:
    row = await db.get(RevenuePlans, (b.month, scope.plan_key), with_for_update=True)
    if not row:
        if b.amount is None:
            return _plan_out(b.month, None)
        row = RevenuePlans(month=b.month, branch=scope.plan_key, history=[])
        db.add(row)
    elif (row.amount, row.distribution) == (b.amount, b.distribution):
        return _plan_out(b.month, row)
    row.amount, row.distribution = b.amount, b.distribution
    change: dict[str, Any] = {
        "id": str(uuid.uuid4()), "at": utcnow().isoformat(), "author": full_name(user),
        "amount": None if b.amount is None else float(b.amount), "distribution": b.distribution,
    }
    row.history = [change, *row.history]
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise conflict("План щойно змінив інший адміністратор, оновіть сторінку")
    return _plan_out(b.month, row)


# ---------------------------------------------------------------- «Категорії й товари»

@dataclass
class _Line:
    order_id: uuid.UUID
    item_id: str
    category: str
    product: str
    name: str
    qty: int
    weight: Decimal


@dataclass
class _Sale:
    """What a line has brought in the period; `counted` — its order was sold in it."""

    line: _Line
    revenue: Decimal
    counted: bool


async def _lines(db: AsyncSession, orders: Any) -> dict[uuid.UUID, list[_Line]]:
    products = {str(i): (name, cat) for i, name, cat in (
        await db.execute(select(ConstructorProducts.id, ConstructorProducts.name, ConstructorProducts.category_id))
    ).all()}
    q = select(
        OrderItems.order_id, OrderItems.id, OrderItems.product_id, OrderItems.name, OrderItems.qty, OrderItems.price, OrderItems.discount,
    ).where(OrderItems.order_id.in_(orders)).order_by(OrderItems.order_id, OrderItems.position)
    out: dict[uuid.UUID, list[_Line]] = defaultdict(list)
    for order_id, item_id, product_id, name, qty, price, discount in (await db.execute(q)).all():
        known, category = products.get(product_id or "", (name, NO_CATEGORY))
        product = product_id if product_id in products else f"name:{name}"
        out[order_id].append(_Line(order_id, str(item_id), category, product, known, qty, cents(price) - cents(discount)))
    return out


async def _returned(db: AsyncSession, p: Period) -> dict[uuid.UUID, dict[str, Decimal]]:
    """Order → line → how much was returned for it in the period, as the receipts say."""
    q = select(Receipts.order_id, Receipts.returned).where(Receipts.kind == "return", Receipts.at >= p.start, Receipts.at < p.end)
    out: dict[uuid.UUID, dict[str, Decimal]] = defaultdict(lambda: defaultdict(lambda: ZERO))
    for order_id, lines in (await db.execute(q)).all():
        for x in lines or []:
            out[order_id][x["itemId"]] += cents(x["sum"])
    return out


async def _sales(db: AsyncSession, scope: Scope, p: Period) -> list[_Sale]:
    """The money of an order is split between its lines by their price; a return goes to the lines that were returned."""
    got: dict[uuid.UUID, Decimal] = defaultdict(lambda: ZERO)
    back: dict[uuid.UUID, Decimal] = defaultdict(lambda: ZERO)
    for f in await flows(db, scope, p):
        (back if f.refund else got)[f.order_id] += f.amount
    s = sold()
    counted = set((await db.execute(select(s.c.id).where(_sold_in(s, scope, p)))).scalars())
    # every order with money in the period: the condition instead of a list of thousands of ids
    paid = select(OrderPayments.order_id).where(LIVE, OrderPayments.at >= p.start, OrderPayments.at < p.end)
    refunds = select(OrderPayments.order_id).join(PaymentRefunds, PaymentRefunds.payment_id == OrderPayments.id)
    lines = await _lines(db, paid.union(refunds.where(LIVE, PaymentRefunds.at >= p.start, PaymentRefunds.at < p.end)))
    returned = await _returned(db, p) if back else {}
    out = []
    for order_id in {*got, *back}:
        mine = lines.get(order_id)
        if not mine:
            continue
        weights = [x.weight for x in mine]
        sums = split_sum(got[order_id], weights)
        rest = -back[order_id]
        exact = returned.get(order_id, {}) if rest else {}
        if exact and set(exact) <= {x.item_id for x in mine} and sum(exact.values()) <= rest:
            sums = [x - exact.get(line.item_id, ZERO) for x, line in zip(sums, mine)]
            rest -= sum(exact.values())
        sums = [x - part for x, part in zip(sums, split_sum(rest, weights))]
        out += [_Sale(line, x, order_id in counted) for line, x in zip(mine, sums)]
    return out


def _top(sales: list[_Sale], key: str, names: dict[str, str], metric: str, limit: int, rest: bool) -> list[TopRow]:
    money: dict[str, Decimal] = defaultdict(lambda: ZERO)
    orders: dict[str, set[uuid.UUID]] = defaultdict(set)
    pieces: dict[str, int] = defaultdict(int)
    for x in sales:
        k = getattr(x.line, key)
        money[k] += x.revenue
        if x.counted:
            orders[k].add(x.line.order_id)
            pieces[k] += x.line.qty
    rows = [TopRow(id=k, name=names[k], revenue=v, qty=len(orders[k]), pieces=pieces[k]) for k, v in money.items()]
    order = {"revenue": lambda r: r.revenue, "qty": lambda r: r.pieces, "orders": lambda r: r.qty}[metric]
    rows.sort(key=lambda r: (-order(r), -r.revenue, r.name))
    if not rest or len(rows) <= limit:
        return rows[:limit]
    top, tail = rows[: limit - 1], {r.id for r in rows[limit - 1 :]}
    other = [x for x in sales if getattr(x.line, key) in tail]
    return [*top, TopRow(
        id=REST, name="Інше", revenue=sum((x.revenue for x in other), ZERO),
        qty=len({x.line.order_id for x in other if x.counted}), pieces=sum(x.line.qty for x in other if x.counted),
    )]


async def categories(db: AsyncSession, scope: Scope, p: Period, metric: str, limit: int, rest: bool) -> list[TopRow]:
    names = {NO_CATEGORY: "Без категорії", **{c["id"]: c["name"] for c in CATEGORIES}}
    sales = await _sales(db, scope, p)
    return _top(sales, "category", {x.line.category: names.get(x.line.category, "Без категорії") for x in sales}, metric, limit, rest)


async def products(db: AsyncSession, scope: Scope, p: Period, category: str, metric: str, limit: int) -> list[TopRow]:
    sales = [x for x in await _sales(db, scope, p) if x.line.category == category]
    return _top(sales, "product", {x.line.product: x.line.name for x in sales}, metric, limit, False)


# ---------------------------------------------------------------- «Канали продажу»

async def channels(db: AsyncSession, scope: Scope, p: Period) -> list[ChannelRow]:
    money: dict[str, Decimal] = defaultdict(lambda: ZERO)
    orders: dict[str, int] = defaultdict(int)
    for f in await flows(db, scope, p):
        money[f.channel] += f.amount
    for _, channel in await sold_moments(db, scope, p):
        orders[channel] += 1
    return [ChannelRow(channel=c, orders=orders[c], revenue=money[c]) for c in CHANNELS]


async def _new_clients(db: AsyncSession, scope: Scope, p: Period) -> dict[str, int]:
    """By the channel of the first order the client has ever paid for, in any branch."""
    s = sold()
    place = func.row_number().over(partition_by=s.c.client_id, order_by=(s.c.at, s.c.id)).label("place")
    first = select(s, place).where(s.c.client_id.is_not(None)).subquery()
    q = select(first.c.channel, func.count()).where(first.c.place == 1, _sold_in(first, scope, p)).group_by(first.c.channel)
    return dict((await db.execute(q)).tuples().all())


async def _conversion(db: AsyncSession, p: Period) -> dict[str, int]:
    """Of the clients who wrote in the channel in the period — how many made an order in it."""
    wrote = select(distinct(ChatMessages.chat_id).label("chat"), ChatMessages.channel).where(
        ChatMessages.direction == "in", ChatMessages.at >= p.start, ChatMessages.at < p.end,
    ).subquery()
    made = select(Orders.contact_id).where(
        Orders.contact_id.is_not(None), Orders.status.not_in((*DEAD, *QUOTES)), Orders.created_at >= p.start, Orders.created_at < p.end,
    )
    done = func.sum(case((Chats.contact_id.in_(made), 1), else_=0))
    q = select(wrote.c.channel, func.count(), done).join(Chats, Chats.id == wrote.c.chat).group_by(wrote.c.channel)
    return {channel: round(100 * n / total) for channel, total, n in (await db.execute(q)).all()}


async def channel_weeks(db: AsyncSession, scope: Scope, p: Period, prev: Period) -> ChannelWeeks:
    """Orders of the last weeks, the current one included; the rest is about the period."""
    monday = today() - timedelta(days=today().weekday())
    weeks = [monday - timedelta(weeks=WEEKS - 1 - n) for n in range(WEEKS)]
    counts = {w: dict.fromkeys(CHANNELS, 0) for w in weeks}
    for at, channel in await sold_moments(db, scope, Period(weeks[0], today())):
        counts[at.date() - timedelta(days=at.weekday())][channel] += 1
    now = {r.channel: r.revenue for r in await channels(db, scope, p)}
    was = {r.channel: r.revenue for r in await channels(db, scope, prev)}
    fresh = await _new_clients(db, scope, p)
    # a conversation has no branch, so there is nothing to divide by
    talks = {} if scope.ids else await _conversion(db, p)
    return ChannelWeeks(
        weeks=[{"week": w.isoformat(), **counts[w]} for w in weeks],
        extra={
            c: ChannelExtra(
                new_clients=fresh.get(c, 0),
                conversion=talks.get(c),
                delta=round(float((now[c] - was[c]) / was[c] * 100), 1) if was[c] > 0 else None,
            )
            for c in CHANNELS
        },
    )
