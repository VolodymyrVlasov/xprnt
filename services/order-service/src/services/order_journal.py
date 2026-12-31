"""The journal of orders: tabs, filters, counters, saved views and the widgets of the dashboard."""
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable, Optional

from fastapi import Request
from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.bank import BankOperations
from src.models.client import ClientCompanies, Contacts
from src.models.order import OrderViews, Orders
from src.models.production import WorkTasks
from src.models.staff import Employees
from src.models.user import Users
from src.schemas.order import Facets, OrderPage, OrderTab, Participant, TableSettings, Transition
from src.services import analytics
from src.services.access import aware, full_name, role_of, roles_of, utcnow
from src.services.clients import matches
from src.services.order_base import OFFICE, in_branches, money_text, orders_out, visible_ids, waits_merged
from src.services.order_states import FINAL, QUOTES, STATUSES, journal_move
from src.services.prepress import ref_of, unprepared, unsolved
from src.services.rights import has_right
from src.services.staff import KYIV, bad, scope_of
from src.services.terms import start_blocks

TABS = [OrderTab(id="tab-production", name="У виробництві", statuses=["execution", "printing", "printed", "postprint"])]
COLUMNS = ("payment", "number", "client", "sum", "status", "delivery", "deadline", "manager", "executor", "channel")
HIDDEN = ("manager", "executor", "channel")
PAYMENT = {"paid": ("paid",), "unpaid": ("pending", "failed"), "refunded": ("refunded",)}
SORT = {
    "created_desc": (Orders.created_at.desc(), Orders.number_id.desc()),
    "created_asc": (Orders.created_at, Orders.number_id),
    "deadline_asc": (Orders.finish_at.is_(None), Orders.finish_at, Orders.created_at.desc()),
    "deadline_desc": (Orders.finish_at.is_(None), Orders.finish_at.desc(), Orders.created_at.desc()),
}
ACCEPTED = Orders.manager_id.is_not(None)


def _list(q: Any, key: str) -> list[str]:
    return [x for x in q.get(key, "").split(",") if x]


def _id(value: str) -> Optional[uuid.UUID]:
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


def _day(value: Optional[str], end: bool = False) -> Optional[datetime]:
    """The start of a day in Kyiv, or of the next one."""
    if not value:
        return None
    try:
        day = date.fromisoformat(value)
    except ValueError:
        raise bad("Перевірте період")
    return datetime.combine(day + timedelta(days=end), time(), KYIV).astimezone(timezone.utc)


async def _filters(db: AsyncSession, request: Request) -> list[ColumnElement[bool]]:
    """Everything but the states."""
    q = request.query_params
    out: list[ColumnElement[bool]] = []
    if since := _day(q.get("from")):
        out.append(Orders.created_at >= since)
    if till := _day(q.get("to"), end=True):
        out.append(Orders.created_at < till)
    if channels := _list(q, "channel"):
        out.append(Orders.channel.in_(channels))
    if q.get("payment") in PAYMENT:
        out.append(Orders.payment_status.in_(PAYMENT[q["payment"]]))
    for key, column in (("branch", Orders.branch_id), ("production", Orders.production_branch_id)):
        if branch := _id(q.get(key, "")):
            out.append(column == branch)
    # from a report: the orders it has counted, by the day of the first payment, and the own company that sold them
    if q.get("paid_from") or q.get("paid_to"):
        out.append(analytics.sold_orders((_day(q.get("paid_from")), _day(q.get("paid_to"), end=True))))
    if seller := _id(q.get("seller", "")):
        out.append(Orders.company_id == seller)
    # OR inside one role, AND between the roles
    people: dict[str, list[uuid.UUID]] = {}
    for p in _list(q, "participants"):
        role, _, raw = p.partition(":")
        if person := _id(raw):
            people.setdefault(role, []).append(person)
    for role, ids in people.items():
        if role == "client":
            out.append(or_(Orders.payer_id.in_(ids), Orders.contact_id.in_(ids)))
        elif role == "manager":
            out.append(Orders.manager_id.in_(ids))
        else:
            work = and_(WorkTasks.employee_id.in_(ids), WorkTasks.begins <= utcnow())
            out.append(Orders.id.in_(select(WorkTasks.order_id).where(work)))
    return out


async def tabs_of(db: AsyncSession, user: Users) -> list[OrderTab]:
    row = await db.get(OrderViews, user.id)
    return TABS if row is None or row.tabs is None else [OrderTab(**t) for t in row.tabs]


async def _scope(db: AsyncSession, user: Users, request: Request) -> ColumnElement[bool]:
    return in_branches(await scope_of(db, user, request))


async def tab_query(db: AsyncSession, user: Users, request: Request) -> tuple[ColumnElement[bool], list[str]]:
    """Orders of a tab without the states, and the states chosen in it. «pending» — not accepted yet, any state."""
    q = request.query_params
    tab = q.get("tab", "all")
    where = [await _scope(db, user, request), *await _filters(db, request)]
    if tab == "pending":
        return and_(~ACCEPTED, *where), []
    own = next((t for t in await tabs_of(db, user) if t.id == tab), None) if tab != "all" else None
    states = own.statuses if own else _list(q, "status")
    if "statuses_override" in q:
        states = _list(q, "statuses_override")
    return and_(ACCEPTED, *where), states


def _in(where: ColumnElement[bool], states: list[str]) -> ColumnElement[bool]:
    return and_(where, Orders.status.in_(states)) if states else where


async def count(db: AsyncSession, where: ColumnElement[bool]) -> int:
    return (await db.execute(select(func.count()).select_from(Orders).where(where))).scalar_one()


async def journal(db: AsyncSession, user: Users, request: Request, cursor: int, limit: int) -> OrderPage:
    scope = await _scope(db, user, request)
    if request.query_params.get("group") == "new":
        rows = (await db.execute(select(Orders).where(scope, ~ACCEPTED).order_by(*SORT["created_desc"]).limit(200))).scalars().all()
        return OrderPage(total=await count(db, and_(scope, ~ACCEPTED)), items=await orders_out(db, user, list(rows)))
    where = _in(*await tab_query(db, user, request))
    sort = SORT.get(request.query_params.get("sort", ""), SORT["created_desc"])
    rows = (await db.execute(select(Orders).where(where).order_by(*sort).offset(cursor).limit(limit))).scalars().all()
    total = await count(db, where)
    return OrderPage(
        total=total,
        items=await orders_out(db, user, list(rows)),
        next_cursor=str(cursor + limit) if cursor + limit < total else None,
        all_total=await count(db, and_(scope, ACCEPTED)),
    )


async def tab_count(db: AsyncSession, user: Users, request: Request) -> int:
    return await count(db, _in(*await tab_query(db, user, request)))


async def facets(db: AsyncSession, user: Users, request: Request) -> Facets:
    """How many orders every state has under all the other filters."""
    where, states = await tab_query(db, user, request)
    found = dict((await db.execute(select(Orders.status, func.count()).where(where).group_by(Orders.status))).tuples().all())
    by = {s: found.get(s, 0) for s in STATUSES}
    return Facets(status=by, total=sum(n for s, n in by.items() if not states or s in states))


async def transitions(db: AsyncSession, user: Users, ids: Iterable[str]) -> list[Transition]:
    known = [x for i in ids if (x := _id(i))]
    mine = in_branches(await visible_ids(db, user))
    rows = (await db.execute(select(Orders).where(Orders.id.in_(known), mine))).scalars().all()
    roles, blocks, unready = roles_of(user), await start_blocks(db, rows), await unprepared(db, rows)
    return [
        Transition(status=s, allowed=[o.id for o in rows if journal_move(roles, o.status, s, blocks.get(o.id), waits_merged(o), unready.get(o.id))])
        for s in STATUSES
    ]


async def participants(db: AsyncSession, user: Users, q: str, scope: str) -> list[Participant]:
    q = q.strip()
    if len(q) < 2:
        return []
    out: list[Participant] = []
    if scope in ("all", "client"):
        for kind, model, word in (("contacts", Contacts, "контакт"), ("companies", ClientCompanies, "компанія")):
            found = await db.execute(select(model.id, model.name).where(matches(kind, q)).order_by(model.name).limit(6))
            out += [Participant(id=i, role="client", name=name, sub=word) for i, name in found.all()]
    if scope in ("all", "manager", "exec"):
        mine = {str(i) for i in await visible_ids(db, user)}
        for e in (await db.execute(select(Employees).order_by(Employees.created_at))).scalars():
            has = {*roles_of(e.user)}
            if q.lower() not in full_name(e.user).lower() or not {str(e.branch_id), *e.extra_branch_ids} & mine:
                continue
            for role, fits in (("manager", has & {*OFFICE}), ("exec", has - {*OFFICE})):
                if fits and scope in ("all", role):
                    out.append(Participant(id=e.id, role=role, name=full_name(e.user), sub=e.title))
    return out


# ---------------------------------------------------------------- saved views

async def _view(db: AsyncSession, user: Users) -> OrderViews:
    row = await db.get(OrderViews, user.id)
    if not row:
        row = OrderViews(user_id=user.id)
        db.add(row)
    return row


async def save_tabs(db: AsyncSession, user: Users, tabs: list[OrderTab]) -> list[OrderTab]:
    if len(tabs) > 6:
        raise bad("Не більше 6 користувацьких вкладок")
    if any(not 1 <= len(t.name.strip()) <= 24 for t in tabs):
        raise bad("Назва вкладки — від 1 до 24 символів")
    if len({t.id for t in tabs} | {"all", "pending"}) != len(tabs) + 2:
        raise bad("Вкладки не можуть повторюватись")
    tabs = [t.model_copy(update={"name": t.name.strip(), "order": n}) for n, t in enumerate(tabs)]
    (await _view(db, user)).tabs = [t.model_dump() for t in tabs]
    await db.commit()
    return tabs


def _default_columns() -> TableSettings:
    return TableSettings(columns=[{"id": c, "order": n, "visible": c not in HIDDEN} for n, c in enumerate(COLUMNS)])


async def table(db: AsyncSession, user: Users) -> TableSettings:
    row = await db.get(OrderViews, user.id)
    return TableSettings(columns=row.columns) if row and row.columns else _default_columns()


async def save_table(db: AsyncSession, user: Users, b: Optional[TableSettings]) -> TableSettings:
    """None — back to the default."""
    (await _view(db, user)).columns = b.model_dump()["columns"] if b else None
    await db.commit()
    return b or _default_columns()


# ---------------------------------------------------------------- widgets

def _row(o: Orders) -> dict[str, Any]:
    return {"order_id": o.id, "order_number": o.number, "customer_name": o.payer_name or o.contact_name}


async def ready_for_pickup(db: AsyncSession, user: Users, request: Request) -> dict[str, Any]:
    """«Готові до видачі»: everything that is «Готово», the longest waiting first."""
    where = and_(await _scope(db, user, request), Orders.status == "done")
    rows = (await db.execute(select(Orders).where(where).order_by(Orders.ready_at).limit(50))).scalars()
    return {"total": await count(db, where), "items": [{**_row(o), "summary": o.summary} for o in rows]}


async def attention(db: AsyncSession, user: Users, request: Request) -> dict[str, Any]:
    """«Потребують уваги»: overdue orders, errors of layouts, money nobody knows the order of, and orders that wait for
    the money longer than a day."""
    now = utcnow()
    late = and_(Orders.finish_at < now, Orders.status.not_in((*FINAL, *QUOTES, "pending", "done", "waiting_delivery")))
    unpaid = and_(Orders.status == "pending", Orders.payment_status != "paid", Orders.super_order.is_(None), Orders.created_at < now - timedelta(days=1))
    if role_of(user) not in OFFICE:
        unpaid = Orders.id.is_(None)
    where = and_(await _scope(db, user, request), ACCEPTED, or_(late, unpaid))
    rows = (await db.execute(select(Orders).where(where).order_by(Orders.finish_at).limit(50))).scalars()
    items = []
    for o in rows:
        waits = o.status == "pending"
        days = (now - aware(o.created_at if waits else o.finish_at)).days
        reason = f"{'Рахунок не оплачено' if o.payment_method == 'bank' else 'Не оплачено'} {days} дн." if waits else (
            f"Прострочено на {days} дн." if days else "Прострочено"
        )
        items.append({
            **_row(o), "status": o.status, "reason_kind": "unpaid" if waits else "overdue",
            "severity": "warning" if waits else "error", "reason": reason,
        })
    total = await count(db, where)
    if role_of(user) != "postpress":
        for o, it, _ in await unsolved(db, await _scope(db, user, request)):
            total += 1
            items.append({
                **_row(o), "status": o.status, "reason_kind": "preflight", "severity": "error",
                "reason": f"Помилка макета · виріб {it.position + 1}", "link": f"/preflight/{ref_of(o, it)}",
            })
    if role_of(user) in OFFICE and await has_right(db, user, "bank"):
        # money belongs to a company, not to a branch
        unknown = BankOperations.state == "new"
        total += (await db.execute(select(func.count()).select_from(BankOperations).where(unknown))).scalar_one()
        for x in (await db.execute(select(BankOperations).where(unknown).order_by(BankOperations.at.desc()).limit(50))).scalars():
            items.append({
                "order_id": x.id, "order_number": "", "customer_name": x.party, "status": None, "reason_kind": "payment",
                "severity": "warning", "reason": f"Нерозпізнана оплата {money_text(x.amount)}", "link": f"/bank/{x.id}",
            })
    # errors first, among the warnings the unknown money before the unpaid orders
    items.sort(key=lambda x: (x["severity"] != "error", x["reason_kind"] != "payment"))
    return {"total": total, "items": items[:50]}

