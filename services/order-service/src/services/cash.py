"""What «Каса» shows: the journal of receipts, one receipt, shifts, orders that wait for the cashier."""
import re
import uuid
from decimal import Decimal
from typing import Any, Iterable, Optional

from sqlalchemy import ColumnElement, String, and_, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.client import ContactPoints, Contacts
from src.models.money import CashShifts, MoneyConnections, PaymentRefunds, Receipts
from src.models.order import OrderPayments, Orders
from src.models.staff import Branches, OwnCompanies
from src.schemas.money import CompanyShift, PosOrder, PosPage, PosRow, ReceiptPage, ReceiptRow, ReceiptView, ShiftPage, ShiftView
from src.schemas.order import OrderMoney
from src.services.access import aware
from src.services.clients import phone_of
from src.services.order_base import cents, own_companies, short_name
from src.services.order_journal import _day, _list
from src.services.order_money import income_of, money_many, money_of, payment_out, receipt_values, refunds_of
from src.services.order_states import DEAD, QUOTES
from src.services.own_companies import income_limit
from src.services.returns import left_of
from src.services.staff import today

CASH_MOVES = ("cashIn", "cashOut")


class Names:
    """Names of the companies and branches of a page."""

    def __init__(self, companies: dict[uuid.UUID, OwnCompanies], branches: dict[uuid.UUID, str]):
        self.companies, self.branches = companies, branches

    @classmethod
    async def load(cls, db: AsyncSession) -> "Names":
        branches = await db.execute(select(Branches.id, Branches.name))
        return cls({c.id: c for c in await own_companies(db)}, dict(branches.tuples().all()))

    def of(self, x: Any) -> dict[str, str]:
        return {"company_name": short_name(self.companies[x.company_id]), "branch_name": self.branches.get(x.branch_id, "")}


def _uuids(ids: Iterable[str]) -> list[uuid.UUID]:
    out = []
    for i in ids:
        try:
            out.append(uuid.UUID(i))
        except ValueError:
            continue
    return out


def page_of(items: list[Any], total: int, cursor: int) -> dict[str, Any]:
    end = cursor + len(items)
    return {"items": items, "total": total, "next_cursor": str(end) if items and end < total else None}


async def count(db: AsyncSession, q: Any) -> int:
    return (await db.execute(select(func.count()).select_from(q.order_by(None).subquery()))).scalar_one()


def like(column: Any, q: str) -> ColumnElement[bool]:
    return column.icontains(q, autoescape=True)


# ---------------------------------------------------------------- receipts

def _row(r: Receipts, o: Optional[Orders], names: Names) -> dict[str, Any]:
    client = (o.payer_name or o.contact_name) if o else None
    return {**receipt_values(r), **names.of(r), "order_number": o.number if o else None, "client": client}


async def rows(db: AsyncSession, receipts: list[Receipts]) -> list[ReceiptRow]:
    names = await Names.load(db)
    q = select(Orders).where(Orders.id.in_([r.order_id for r in receipts if r.order_id]))
    orders = {o.id: o for o in (await db.execute(q)).scalars()}
    return [ReceiptRow(**_row(r, orders.get(r.order_id), names)) for r in receipts]


async def receipts(db: AsyncSession, scope: list[str], q: Any, cursor: int, limit: int) -> ReceiptPage:
    where: list[ColumnElement[bool]] = [Receipts.branch_id.in_(_uuids(scope))]
    if q.get("tab") == "errors":
        where.append(Receipts.state == "error")
    else:
        if since := _day(q.get("from")):
            where.append(Receipts.at >= since)
        if till := _day(q.get("to"), end=True):
            where.append(Receipts.at < till)
    method = case((Receipts.kind.in_(CASH_MOVES), "service"), else_=Receipts.method).label("method")
    facets: dict[str, dict[str, int]] = {"states": {"done": 0, "error": 0}, "by": {"system": 0, "manual": 0}}
    for name, column in (("companies", Receipts.company_id), ("methods", method), ("states", Receipts.state), ("by", Receipts.manual)):
        found = (await db.execute(select(column, func.count()).where(*where).group_by(column))).tuples().all()
        words = {(("manual" if k else "system") if name == "by" else str(k)): n for k, n in found}
        facets[name] = {**facets.get(name, {}), **words}
    if "companies" in q:
        where.append(Receipts.company_id.in_(_uuids(_list(q, "companies"))))
    if "methods" in q:
        where.append(method.in_(_list(q, "methods")))
    if "states" in q:
        where.append(Receipts.state.in_(_list(q, "states")))
    if "by" in q:
        where.append(Receipts.manual.in_([x == "manual" for x in _list(q, "by")]))
    query = select(Receipts).outerjoin(Orders, Orders.id == Receipts.order_id).join(OwnCompanies, OwnCompanies.id == Receipts.company_id)
    if text := q.get("q", "").strip():
        columns = (Receipts.number, Orders.number, Orders.payer_name, Orders.contact_name, OwnCompanies.name)
        amount = like(cast(Receipts.amount, String), re.sub(r"\s", "", text).replace(",", "."))
        where.append(or_(*(like(x, text) for x in columns), amount))
    query = query.where(*where)
    # what is not issued needs a person: first
    order = (case((Receipts.state == "error", 0), else_=1), Receipts.at.desc(), Receipts.id)
    found = list((await db.execute(query.order_by(*order).offset(cursor).limit(limit))).scalars())
    return ReceiptPage(**page_of(await rows(db, found), await count(db, query), cursor), facets=facets)


async def failed_count(db: AsyncSession, scope: list[str]) -> int:
    q = select(func.count()).select_from(Receipts).where(Receipts.state == "error", Receipts.branch_id.in_(_uuids(scope)))
    return (await db.execute(q)).scalar_one()


async def _register_name(db: AsyncSession, r: Any) -> str:
    c = await db.get(MoneyConnections, (r.company_id, "prro", str(r.branch_id)))
    return c.name if c else "—"


async def view(db: AsyncSession, r: Receipts) -> ReceiptView:
    # «Банк» builds its journal with the helpers of this file
    from src.services import bank

    names = await Names.load(db)
    o = await db.get(Orders, r.order_id) if r.order_id else None
    payment, all_ = None, [r]
    if o:
        q = select(OrderPayments).where(OrderPayments.order_id == o.id, OrderPayments.method == r.method, OrderPayments.canceled.is_(None))
        payment = (await db.execute(q.order_by(OrderPayments.at.desc()).limit(1))).scalar_one_or_none()
        all_ = list((await db.execute(select(Receipts).where(Receipts.order_id == o.id).order_by(Receipts.at))).scalars())
    shift = await db.get(CashShifts, r.shift_id) if r.shift_id else None
    source = next((x for x in all_ if x.id == r.source_id), None)
    vat = names.companies[r.company_id].vat and r.kind in ("sale", "return")
    return ReceiptView(
        **_row(r, o, names),
        register_name=await _register_name(db, r),
        shift_number=shift.number if shift else None,
        vat=cents(r.amount / 6) if vat else None,
        lines=r.lines,
        payment=payment_out(payment, (await refunds_of(db, [payment.id])).get(payment.id, [])) if payment else None,
        payout=await bank.paid_out(db, payment) if payment and r.kind == "sale" else None,
        source={"id": source.id, "number": source.number} if source else None,
        returns=[{"id": x.id, "number": x.number, "amount": float(x.amount), "state": x.state} for x in all_ if x.source_id == r.id],
        returnable=left_of(r, all_),
    )


async def printed(db: AsyncSession, number: str) -> list[ReceiptView]:
    """Issued receipts of an order for the print window, the last one first."""
    q = select(Receipts).join(Orders, Orders.id == Receipts.order_id).where(Orders.number == number, Receipts.state == "done")
    return [await view(db, r) for r in (await db.execute(q.order_by(Receipts.at.desc()))).scalars().all()]


# ---------------------------------------------------------------- shifts

async def _shift_views(db: AsyncSession, shifts: list[CashShifts], names: Names) -> list[ShiftView]:
    q = select(Receipts.shift_id, Receipts.kind, Receipts.method, func.count(), func.sum(Receipts.amount))
    q = q.where(Receipts.shift_id.in_([s.id for s in shifts]), Receipts.state == "done")
    sums: dict[uuid.UUID, list[tuple[str, bool, int, Decimal]]] = {}
    for shift_id, kind, method, n, total in (await db.execute(q.group_by(Receipts.shift_id, Receipts.kind, Receipts.method))).tuples():
        sums.setdefault(shift_id, []).append((kind, method == "cash", n, cents(total)))
    out = []
    for s in shifts:
        mine = sums.get(s.id, [])
        of = lambda kind, cash=None: sum((t for k, c, _, t in mine if k == kind and cash in (None, c)), Decimal(0))  # noqa: E731, B023
        failed, failed_sum, drawer = 0, Decimal(0), s.drawer
        if not s.closed_at:
            waits = select(func.count(), func.coalesce(func.sum(Receipts.amount), 0))
            waits = waits.where(Receipts.company_id == s.company_id, Receipts.branch_id == s.branch_id, Receipts.state == "error")
            failed, failed_sum = (await db.execute(waits)).tuples().one()
            c = await db.get(MoneyConnections, (s.company_id, "prro", str(s.branch_id)))
            drawer = c.drawer if c else Decimal(0)
        out.append(
            ShiftView(
                id=s.id, company_id=s.company_id, branch_id=s.branch_id, **names.of(s), number=s.number,
                opened_at=aware(s.opened_at), closed=s.closed, count=sum(n for k, _, n, _ in mine if k in ("sale", "return")),
                cash_in=of("cashIn"), cash_out=of("cashOut"), cash=of("sale", True), card=of("sale", False),
                returned=of("return"), drawer=drawer or 0, failed=failed, failed_sum=failed_sum,
            )
        )
    return out


async def shift_view(db: AsyncSession, s: CashShifts) -> ShiftView:
    return (await _shift_views(db, [s], await Names.load(db)))[0]


async def shifts(db: AsyncSession, scope: list[str], admin: bool) -> list[CompanyShift]:
    """A register of every company that takes cash and cards, in every branch of the request."""
    names, year = await Names.load(db), today().year
    open_ = list((await db.execute(select(CashShifts).where(CashShifts.closed_at.is_(None)))).scalars())
    views = {(v.company_id, v.branch_id): v for v in await _shift_views(db, open_, names)}
    registers = {(c.company_id, c.branch): c for c in (await db.execute(select(MoneyConnections).where(MoneyConnections.service == "prro"))).scalars()}
    income = await income_of(db, list(names.companies.values()), year) if admin else {}
    out = []
    for branch_id in _uuids(scope):
        for company in names.companies.values():
            shift = views.get((company.id, branch_id))
            if not company.retail and not shift:
                continue
            c = registers.get((company.id, str(branch_id)))
            row = CompanyShift(
                company_id=company.id, branch_id=branch_id, company_name=short_name(company), branch_name=names.branches.get(branch_id, ""),
                register_name=c.name if c else "", drawer=c.drawer if c else 0, shift=shift,
            )
            if admin:
                limit = income_limit(company.tax, year)
                row.limit_left = None if limit is None else round(limit - float(income[company.id]), 2)
            out.append(row)
    return out


async def closed_shifts(db: AsyncSession, scope: list[str], cursor: int, limit: int) -> ShiftPage:
    q = select(CashShifts).where(CashShifts.closed_at.is_not(None), CashShifts.branch_id.in_(_uuids(scope)))
    found = list((await db.execute(q.order_by(CashShifts.closed_at.desc(), CashShifts.id).offset(cursor).limit(limit))).scalars())
    return ShiftPage(**page_of(await _shift_views(db, found, await Names.load(db)), await count(db, q), cursor))


# ---------------------------------------------------------------- orders of the cashier

def _sum(q: Any) -> Any:
    return func.coalesce(q.correlate(Orders).scalar_subquery(), 0)


LIVE = and_(OrderPayments.order_id == Orders.id, OrderPayments.canceled.is_(None))
RECEIVED = _sum(select(func.sum(OrderPayments.amount)).where(LIVE)) + Orders.baf_paid
# the same as `missing` of the money of an order: received without a receipt
MISSING = (
    _sum(select(func.sum(OrderPayments.amount)).where(LIVE, OrderPayments.method != "bank"))
    - _sum(select(func.sum(PaymentRefunds.amount)).join(OrderPayments, OrderPayments.id == PaymentRefunds.payment_id).where(LIVE, OrderPayments.method != "bank"))
    - _sum(select(func.sum(case((Receipts.kind == "return", -Receipts.amount), else_=Receipts.amount))).where(Receipts.order_id == Orders.id, Receipts.state == "done", Receipts.baf.is_(None)))
)


def _found(text: str) -> ColumnElement[bool]:
    """By the number, the client or a part of the phone."""
    text = text.strip()
    out = [like(x, text) for x in (Orders.number, Orders.payer_name, Orders.contact_name)]
    if re.fullmatch(r"[\d\s()+-]{4,}", text):
        digits = re.sub(r"^38(?=0)", "", re.sub(r"\D", "", text))
        phones = select(ContactPoints.contact_id).where(ContactPoints.kind == "phone", like(ContactPoints.value, digits))
        out.append(Orders.contact_id.in_(phones))
    return or_(*out)


async def receipt_orders(db: AsyncSession, scope: list[str], text: str) -> list[OrderMoney]:
    """For «Фіскалізувати чек»: money without a receipt first; a search also finds what may be returned."""
    q = select(Orders).where(Orders.branch_id.in_(_uuids(scope)))
    if text.strip():
        sold = select(Receipts.order_id).where(Receipts.kind == "sale", Receipts.state == "done")
        q = q.where(_found(text), or_(MISSING > 0, Orders.id.in_(sold)))
    else:
        q = q.where(MISSING > 0)
    q = q.order_by(case((MISSING > 0, 0), else_=1), Orders.created_at.desc()).limit(30)
    found = await money_many(db, list((await db.execute(q)).scalars()))
    return [m for m in found if m.missing > 0 or m.fiscalized > 0]


async def pos_orders(db: AsyncSession, scope: list[str], tab: str, text: str, cursor: int, limit: int) -> PosPage:
    due = Orders.total - RECEIVED
    q = select(Orders).where(Orders.branch_id.in_(_uuids(scope)))
    if text.strip():
        # a search goes over all orders, whatever the tab
        q = q.where(_found(text)).order_by(Orders.created_at.desc())
    elif tab == "receipts":
        start = _day(today().isoformat())
        last = select(Receipts.order_id.label("order"), func.max(Receipts.at).label("at")).where(Receipts.state == "done", Receipts.at >= start)
        last = last.where(Receipts.order_id.is_not(None)).group_by(Receipts.order_id).subquery()
        q = q.join(last, last.c.order == Orders.id).order_by(last.c.at.desc())
    else:
        waits = and_(Orders.payment_status == "pending", Orders.super_order.is_(None), Orders.status.not_in((*DEAD, *QUOTES)), due > 0, OwnCompanies.retail)
        q = q.join(OwnCompanies, OwnCompanies.id == Orders.company_id).where(or_(MISSING > 0, waits))
        # money without a receipt first
        q = q.order_by(case((MISSING > 0, 0), else_=1), Orders.created_at.desc())
    found = list((await db.execute(q.offset(cursor).limit(limit))).scalars())
    out = []
    for m in await money_many(db, found):
        amount = m.total if tab == "receipts" and not text.strip() else m.missing or m.due or m.total
        out.append(PosRow(id=m.order_id, number=m.number, client=m.client, amount=amount))
    return PosPage(**page_of(out, await count(db, q), cursor))


async def pos_order(db: AsyncSession, o: Orders) -> PosOrder:
    contact = await db.get(Contacts, o.contact_id) if o.contact_id else None
    items = [
        {"id": i.id, "name": i.name, "unit": i.unit, "qty": i.qty, "price": float(i.price), "discount": float(i.discount)}
        for i in o.items
    ]
    return PosOrder(money=await money_of(db, o), status=o.status, phone=phone_of(contact) if contact else None, merged_number=o.super_order, items=items)


