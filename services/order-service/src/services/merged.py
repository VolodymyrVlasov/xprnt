"""«Зведені замовлення»: who may join, the invoice, payments and what they close. The rules and the wording are of
admin-v2 mocks/mergedStore.ts.

Locks go in one order everywhere: the orders by id, the payer, the document. `order.super_order` is written only here.
"""
import calendar
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Any, Iterable, Optional, Sequence

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from src.models.client import ClientCompanies, Contacts
from src.models.merged import SuperOrderEvents, SuperOrderPayments, SuperOrders
from src.models.order import OrderPayments, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.merged import InvoiceInput, MergedInput, MergedPatch, MergedPaymentInput
from src.services import channels, chats, clients, order_money, pdf, terms
from src.services.access import SYSTEM, aware, full_name, utcnow
from src.services.chat_settings import channels_on
from src.services.contracts import Buyer, buyer_to_write, buyers_by, send_pdf
from src.services.files import keep_bytes
from src.services.order_base import (
    METHOD, PERSONAL, cents, day_text, log, log_field, money_text, next_number, own_companies, short_name, takes,
)
from src.services.order_states import DEAD, QUOTES
from src.services.staff import KYIV, bad, conflict, missing, today
from src.services.telegram import NotSent, Unknown

logger = logging.getLogger(__name__)
ZERO = Decimal(0)
STATES = ("open", "invoiced", "partial", "paid")
STATE_LABEL = {"open": "Відкрите", "invoiced": "До оплати", "partial": "Частково", "paid": "Оплачено"}
CHANNEL = {"email": "Email", "edo": "Вчасно.ЕДО", "telegram": "Telegram"}
NOT_FOUND = "Зведене не знайдено"
CHANGED = "Зведене щойно змінилося. Спробуйте ще раз"
MANUAL = {"kind": "manual"}


# ---------------------------------------------------------------- money of a document

@dataclass
class Sums:
    """What the orders cost, what was paid besides the document, what is left."""

    # the newest first
    orders: list[Orders] = field(default_factory=list)
    # paid besides the document and through it, by order
    own: dict[uuid.UUID, Decimal] = field(default_factory=dict)
    through: dict[uuid.UUID, Decimal] = field(default_factory=dict)

    @property
    def counted(self) -> list[Orders]:
        return [o for o in self.orders if o.status not in DEAD]

    def to_pay(self, o: Orders) -> Decimal:
        """The part of the invoice."""
        return max(ZERO, cents(o.total) - self.own.get(o.id, ZERO))

    def left(self, o: Orders) -> Decimal:
        return max(ZERO, self.to_pay(o) - self.through.get(o.id, ZERO))

    @property
    def total(self) -> Decimal:
        return sum((cents(o.total) for o in self.counted), ZERO)

    @property
    def billed(self) -> Decimal:
        return sum((self.to_pay(o) for o in self.counted), ZERO)

    @property
    def paid(self) -> Decimal:
        return sum((self.through.get(o.id, ZERO) for o in self.counted), ZERO)

    @property
    def due(self) -> Decimal:
        return sum((self.left(o) for o in self.counted), ZERO)


async def sums(db: AsyncSession, numbers: Iterable[str]) -> dict[str, Sums]:
    numbers = list(numbers)
    out = {n: Sums() for n in numbers}
    if not numbers:
        return out
    found = (await db.execute(select(Orders).where(Orders.super_order.in_(numbers)).order_by(Orders.created_at.desc(), Orders.number.desc()))).scalars()
    by: dict[uuid.UUID, Sums] = {}
    for o in found:
        by[o.id] = out[o.super_order]  # type: ignore[index]
        by[o.id].orders.append(o)
    merged = OrderPayments.super_payment_id.is_not(None).label("merged")
    q = select(OrderPayments.order_id, merged, func.sum(OrderPayments.amount)).group_by(OrderPayments.order_id, merged)
    for order_id, through, amount in (await db.execute(q.where(OrderPayments.order_id.in_(list(by)), OrderPayments.canceled.is_(None)))).all():
        (by[order_id].through if through else by[order_id].own)[order_id] = cents(amount)
    return out


def state_of(s: SuperOrders, m: Sums) -> str:
    if not s.invoice:
        return "open"
    return "paid" if m.due <= 0 else "partial" if m.paid > 0 else "invoiced"


def rule_end(rule: dict, created_at: datetime) -> Optional[datetime]:
    """The last moment of the collecting period: the end of the month, or of the 14th day."""
    if rule["kind"] != "period":
        return None
    day = aware(created_at).astimezone(KYIV).date()
    last = day.replace(day=calendar.monthrange(day.year, day.month)[1]) if rule["every"] == "month" else day + timedelta(days=13)
    return datetime.combine(last, time(23, 59), KYIV)


def _met(rule: dict, created_at: datetime, billed: Decimal) -> bool:
    if billed <= 0:
        return False
    if rule["kind"] == "sum":
        return billed >= cents(rule["amount"])
    end = rule_end(rule, created_at)
    return end is not None and utcnow() > end


def period_text(from_: datetime, to: datetime) -> str:
    """«03–25.11.2026», «15.10–14.11.2026», «25.11.2026»"""
    a, b = (aware(x).astimezone(KYIV).date() for x in (from_, to))
    if a == b:
        return day_text(b)
    if a.year != b.year:
        return f"{day_text(a)}–{day_text(b)}"
    return f"{a:%d}–{day_text(b)}" if a.month == b.month else f"{a:%d.%m}–{day_text(b)}"


def _rule(s: SuperOrders, v: Optional[terms.Valid]) -> dict:
    return s.rule or (v and v.rule) or MANUAL


async def _company_names(db: AsyncSession) -> dict[str, str]:
    return {str(c.id): short_name(c) for c in await own_companies(db)}


def _invoice(s: SuperOrders, names: dict[str, str]) -> Optional[dict[str, Any]]:
    if not s.invoice:
        return None
    x = s.invoice
    return {
        "number": s.invoice_number, "companyId": x["companyId"], "companyName": names.get(x["companyId"], "—"), "date": x["date"],
        "dueDate": x["dueDate"], "amount": x["amount"], "channels": x["sent"] if x["sentAt"] else x["channels"], "sentAt": x["sentAt"],
        "problem": x["problem"],
    }


# ---------------------------------------------------------------- views

def _row(s: SuperOrders, m: Sums, v: Optional[terms.Valid], b: Buyer, names: dict[str, str]) -> dict[str, Any]:
    first, last = (m.orders[-1].created_at, m.orders[0].created_at) if m.orders else (None, None)
    state, rule = state_of(s, m), _rule(s, v)
    end = rule_end(rule, s.created_at)
    return {
        "number": s.number, "createdAt": aware(s.created_at), "payerId": str(s.buyer_id), "payerName": s.payer_name,
        "contactName": b.contact.name if b.contact else None,
        "title": s.title or (f"{s.payer_name} · {period_text(first, last)}" if first and last else s.payer_name),
        "managerName": s.manager_name, "from": first and aware(first), "to": last and aware(last), "ordersCount": len(m.orders),
        "orderNumbers": [o.number for o in reversed(m.counted)], "total": float(m.total),
        "received": float(sum((min(cents(o.total), m.own.get(o.id, ZERO)) for o in m.counted), ZERO) + m.paid), "due": float(m.due),
        "state": state, "rule": rule, "ruleEndsAt": end, "ready": state == "open" and _met(rule, s.created_at, m.billed),
        "overdue": state in ("invoiced", "partial") and s.invoice["dueDate"] < today().isoformat(),  # type: ignore[index]
        "invoice": _invoice(s, names),
    }


async def rows(db: AsyncSession, found: Sequence[SuperOrders]) -> list[dict[str, Any]]:
    ids = {s.buyer_id for s in found}
    money, under, buyers, names = await sums(db, [s.number for s in found]), await terms.valid(db, ids), await buyers_by(db, ids), await _company_names(db)
    return [_row(s, money[s.number], under.get(s.buyer_id), buyers[s.buyer_id], names) for s in found]


async def by_numbers(db: AsyncSession, numbers: Iterable[str]) -> list[SuperOrders]:
    q = select(SuperOrders).where(SuperOrders.number.in_(list(numbers))).order_by(SuperOrders.created_at)
    return list((await db.execute(q)).scalars())


async def find(db: AsyncSession, number: str) -> SuperOrders:
    s = await db.get(SuperOrders, number)
    if not s:
        raise missing(NOT_FOUND)
    return s


async def payments_of(db: AsyncSession, number: str) -> list[SuperOrderPayments]:
    """The newest first, without the canceled ones."""
    p = SuperOrderPayments
    q = select(p).where(p.super_order == number, p.canceled.is_(None)).order_by(p.at.desc(), p.number.desc())
    return list((await db.execute(q)).scalars())


async def _channels(db: AsyncSession, b: Buyer) -> list[dict[str, str]]:
    """Where the invoice can really go now: Вчасно.ЕДО does not take documents from the program yet."""
    out = []
    if b.email and await channels.box_of(db):
        out.append({"id": "email", "address": b.email})
    if b.contact and "telegram" in await channels_on(db):
        reach = await chats.reach(db, b.contact)
        out += [{"id": "telegram", "address": r["address"]} for r in reach if r["channel"] == "telegram" and r["address"] and r["reply"]["mode"] == "free"]
    return out


async def view(db: AsyncSession, s: SuperOrders) -> dict[str, Any]:
    m, v = (await sums(db, [s.number]))[s.number], await terms.valid_of(db, s.buyer_id)
    b = (await buyers_by(db, [s.buyer_id]))[s.buyer_id]
    changed = s.invoice and cents(s.invoice["amount"]) != m.billed
    return {
        **_row(s, m, v, b, await _company_names(db)),
        "orders": [
            {
                "id": str(o.id), "number": o.number, "createdAt": aware(o.created_at), "contactName": o.contact_name, "status": o.status,
                "deadline": o.finish_at and aware(o.finish_at), "sum": float(o.total), "paid": o.payment_status == "paid",
                "paidAmount": float(min(cents(o.total), m.own.get(o.id, ZERO) + m.through.get(o.id, ZERO))), "excluded": o.status in DEAD,
            }
            for o in m.orders
        ],
        "payments": [
            {"id": str(p.id), "number": p.number, "method": p.method, "at": aware(p.at), "amount": float(p.amount), "fromBank": p.operation_id is not None}
            for p in await payments_of(db, s.number)
        ],
        "contract": f"№ {v.contract.number}" if v else None, "contractId": str(v.contract.id) if v else None,
        "sellerId": str(v.contract.seller_id) if v else None, "payDays": v.pay["days"] if v and v.rule else None,
        "changedTo": float(m.billed) if changed else None, "channels": await _channels(db, b),
    }


async def info_for(db: AsyncSession, o: Orders) -> Optional[dict[str, Any]]:
    """Short data of the document for the order it contains."""
    if not o.super_order:
        return None
    s = await find(db, o.super_order)
    m = (await sums(db, [s.number]))[s.number]
    r = _row(s, m, await terms.valid_of(db, s.buyer_id), (await buyers_by(db, [s.buyer_id]))[s.buyer_id], await _company_names(db))
    keys = ("number", "state", "payerName", "from", "to", "ordersCount", "total", "rule", "ruleEndsAt", "invoice")
    through = m.through.get(o.id, ZERO)
    return {
        **{k: r[k] for k in keys}, "paidAmount": float(through or min(cents(o.total), m.own.get(o.id, ZERO))),
        "ownPayment": o.payment_status == "paid" and through == 0,
    }


async def journal(db: AsyncSession, q: dict[str, Any], skip_state: bool = False) -> list[dict[str, Any]]:
    """Filtered here: the state, the sums and the deadline follow from the orders and their money."""
    where = []
    if q.get("manager"):
        where.append(SuperOrders.manager_name == q["manager"])
    if q.get("from"):
        where.append(SuperOrders.created_at >= datetime.combine(q["from"], time(), KYIV).astimezone(timezone.utc))
    if q.get("to"):
        where.append(SuperOrders.created_at < datetime.combine(q["to"] + timedelta(days=1), time(), KYIV).astimezone(timezone.utc))
    found = list((await db.execute(select(SuperOrders).where(*where))).scalars())
    need, tab, states = q["q"].strip().lower(), q["tab"], q["states"]
    tabs = {"open": ("open",), "due": ("invoiced", "partial")}.get(tab, STATES)

    def fits(r: dict[str, Any]) -> bool:
        words = (r["number"], r["payerName"], r["contactName"], r["title"], r["invoice"] and r["invoice"]["number"])
        return (
            r["state"] in tabs and (not need or any(need in (w or "").lower() for w in words))
            and (skip_state or states is None or r["state"] in states) and (not q.get("rule") or r["rule"]["kind"] == q["rule"])
            and (not q.get("overdue") or r["overdue"])
        )

    return [r for r in await rows(db, found) if fits(r)]


def ordered(found: list[dict[str, Any]], sort: str) -> list[dict[str, Any]]:
    down = not sort.endswith("_asc")
    found = sorted(found, key=lambda r: (r["createdAt"], r["number"]), reverse=down or sort.startswith("due"))
    if not sort.startswith("due"):
        return found
    # documents without an unpaid invoice go last whatever the direction
    due = [r for r in found if r["due"] > 0 and r["invoice"]]
    return sorted(due, key=lambda r: r["invoice"]["dueDate"], reverse=down) + [r for r in found if not (r["due"] > 0 and r["invoice"])]


async def history(db: AsyncSession, number: str) -> list[dict[str, Any]]:
    await find(db, number)
    e = SuperOrderEvents
    found = (await db.execute(select(e).where(e.super_order == number).order_by(e.at.desc(), e.id.desc()))).scalars()
    return [{"id": str(x.id), "at": aware(x.at), "author": x.author, "text": x.text, **({"sub": x.sub} if x.sub else {})} for x in found]


def event(db: AsyncSession, s: SuperOrders, author: str, text: str, sub: str = "") -> None:
    db.add(SuperOrderEvents(super_order=s.number, author=author, text=text, sub=sub))


# ---------------------------------------------------------------- who may join

def join_block(o: Orders) -> Optional[str]:
    why = (
        f"вже у {o.super_order}" if o.super_order else {"canceled": "скасовано", "returned": "повернено"}.get(o.status)
        or ("ще розрахунок" if o.status in QUOTES else "передрук без оплати" if o.reprint else "частину оплачено в BAF" if o.baf_paid else None)
    )
    return f"{o.number}: {why}" if why else None


def _joinable() -> list[Any]:
    """Unpaid orders that are in no document. A part paid already stays with the order: the invoice is for whole orders."""
    some = select(OrderPayments.order_id).where(OrderPayments.canceled.is_(None))
    return [
        Orders.super_order.is_(None), Orders.status.not_in((*QUOTES, *DEAD)), Orders.reprint.is_(None), Orders.total > 0, Orders.baf_paid == 0,
        Orders.payment_status.not_in(("paid", "refunded")), Orders.id.not_in(some),
    ]


async def candidates(db: AsyncSession, payer_id: uuid.UUID) -> list[dict[str, Any]]:
    q = select(Orders).where(terms.of_buyers(Orders, [payer_id]), *_joinable()).order_by(Orders.created_at.desc()).limit(500)
    return [
        {"id": str(o.id), "number": o.number, "createdAt": aware(o.created_at), "status": o.status, "sum": float(o.total)}
        for o in (await db.execute(q)).scalars()
    ]


async def payers(db: AsyncSession, text: str, ids: Optional[list[uuid.UUID]] = None) -> list[dict[str, Any]]:
    """Payers for the picker: those with unpaid orders first."""
    buyer = func.coalesce(Orders.payer_id, Orders.contact_id)
    q = select(buyer, func.count(), func.sum(Orders.total)).where(*_joinable()).group_by(buyer)
    if ids is not None:
        q = q.where(terms.of_buyers(Orders, ids))
    unpaid = {i: (n, cents(total)) for i, n, total in (await db.execute(q)).all()}
    known = list(ids or [])
    if ids is None:
        for kind, model in (("companies", ClientCompanies), ("contacts", Contacts)):
            base = select(model.id).where(clients.matches(kind, text)).order_by(model.name)
            known += (await db.execute(base.where(model.id.in_(list(unpaid))).limit(20))).scalars()
            known += (await db.execute(base.limit(20))).scalars()
    known = list(dict.fromkeys(known))
    buyers, under = await buyers_by(db, known), await terms.valid(db, known)
    out = []
    for i in known:
        if not (b := buyers.get(i)):
            continue
        v, (n, total) = under.get(i), unpaid.get(i, (0, ZERO))
        out.append({
            "id": str(i), "name": b.row.name, "contactName": b.contact.name if b.company and b.contact else None,
            "contract": f"№ {v.contract.number}" if v else None, "rule": (v and v.rule) or MANUAL, "unpaidCount": n, "unpaidSum": float(total),
        })
    return sorted(out, key=lambda x: (-x["unpaidCount"], x["name"].lower()))[:20]


# ---------------------------------------------------------------- composition

async def lock_orders(db: AsyncSession, ids: Iterable[uuid.UUID]) -> list[Orders]:
    q = select(Orders).where(Orders.id.in_(list(ids))).order_by(Orders.id)
    return list((await db.execute(q.with_for_update(key_share=True).execution_options(populate_existing=True))).scalars())


async def lock_doc(db: AsyncSession, number: str) -> SuperOrders:
    """After the orders, never before them."""
    q = select(SuperOrders).where(SuperOrders.number == number).with_for_update().execution_options(populate_existing=True)
    s = (await db.execute(q)).scalar_one_or_none()
    if not s:
        raise missing(NOT_FOUND)
    return s


async def order_ids(db: AsyncSession, number: str) -> list[uuid.UUID]:
    return list((await db.execute(select(Orders.id).where(Orders.super_order == number))).scalars())


async def locked(db: AsyncSession, number: str, more: Iterable[uuid.UUID] = ()) -> tuple[SuperOrders, list[Orders]]:
    """The document with its orders and with those that are going to join."""
    more = set(more)
    orders = await lock_orders(db, {*await order_ids(db, number), *more})
    s = await lock_doc(db, number)
    if {o.id for o in orders} - more != set(await order_ids(db, number)) - more:
        raise conflict(CHANGED)
    return s, orders


def _open_only(s: SuperOrders) -> None:
    if s.invoice:
        raise conflict(f"{s.number} має рахунок {s.invoice_number}: спершу скасуйте його")


def _check_rule(rule: Optional[dict]) -> None:
    if rule and rule["kind"] == "sum" and rule["amount"] <= 0:
        raise bad("Вкажіть суму для рахунку")


def _own_rule(rule: Optional[dict], v: Optional[terms.Valid]) -> Optional[dict]:
    """The condition of the contract is not written down: the document follows it when it changes."""
    return None if rule == ((v and v.rule) or MANUAL) else rule


async def _check_join(db: AsyncSession, orders: list[Orders], buyer_id: uuid.UUID) -> None:
    for o in sorted(orders, key=lambda o: aware(o.created_at)):
        if terms.buyer_of(o) != buyer_id:
            raise conflict(f"{o.number}: інший платник")
        if why := join_block(o):
            raise conflict(why)
    paid = select(OrderPayments.order_id).where(OrderPayments.order_id.in_([o.id for o in orders]), OrderPayments.canceled.is_(None))
    part = set((await db.execute(paid)).scalars())
    if o := next((o for o in orders if o.id in part and o.payment_status != "paid"), None):
        raise conflict(f"{o.number}: частину вже оплачено")


async def _new(db: AsyncSession, b: Buyer, manager: str, rule: Optional[dict] = None, title: Optional[str] = None) -> SuperOrders:
    company = b.company is not None
    s = SuperOrders(
        number=f"ЗВ-{await next_number(db, 'ЗВ'):04d}", payer_id=b.row.id if company else None, contact_id=None if company else b.row.id,
        payer_name=b.row.name, title=title, manager_name=manager, rule=rule,
    )
    db.add(s)
    await db.flush()
    return s


async def create(db: AsyncSession, user: Users, b: MergedInput) -> SuperOrders:
    wanted = list(dict.fromkeys(b.order_ids))
    orders = await lock_orders(db, wanted)
    payer = await buyer_to_write(db, b.payer_id, "Виберіть платника")
    rule = b.rule.model_dump() if b.rule else None
    _check_rule(rule)
    if len(orders) != len(wanted):
        raise missing("Замовлення не знайдено")
    v = await terms.valid_of(db, b.payer_id)
    if not orders and not v:
        raise bad("Виберіть хоча б одне замовлення")
    await _check_join(db, orders, b.payer_id)
    s = await _new(db, payer, b.manager_name or full_name(user), _own_rule(rule, v), b.title or None)
    orders.sort(key=lambda o: aware(o.created_at))
    for o in orders:
        o.super_order = s.number
        log(db, o, user, "documents", f"Додано у зведене {s.number}")
    event(db, s, full_name(user), "Зведене створено", f"Замовлення: {', '.join(o.number for o in orders)}" if orders else "")
    await db.commit()
    return s


async def add_orders(db: AsyncSession, user: Users, number: str, ids: list[uuid.UUID]) -> SuperOrders:
    s, found = await locked(db, number, ids)
    _open_only(s)
    orders = [o for o in found if o.id in set(ids)]
    if not orders:
        raise bad("Виберіть хоча б одне замовлення")
    await _check_join(db, orders, s.buyer_id)
    for o in orders:
        o.super_order = s.number
        log(db, o, user, "documents", f"Додано у зведене {s.number}")
    event(db, s, full_name(user), f"Додано {', '.join(o.number for o in orders)}")
    await db.commit()
    return s


async def leave(db: AsyncSession, user: Users, o: Orders) -> Optional[SuperOrders]:
    """`o` is locked. Without its last order the document disappears: None then. Without commit."""
    s = await lock_doc(db, o.super_order)  # type: ignore[arg-type]
    _open_only(s)
    o.super_order = None
    log(db, o, user, "documents", f"Прибрано зі зведеного {s.number}")
    await db.flush()
    if not await order_ids(db, s.number) and not await _ever_paid(db, s.number):
        await db.delete(s)
        await db.flush()
        return None
    event(db, s, full_name(user), f"Прибрано {o.number}")
    return s


async def _ever_paid(db: AsyncSession, number: str) -> bool:
    """A canceled payment is a document too: it keeps the super-order."""
    return (await db.execute(select(SuperOrderPayments.id).where(SuperOrderPayments.super_order == number).limit(1))).first() is not None


async def remove_order(db: AsyncSession, user: Users, number: str, order_id: uuid.UUID) -> Optional[SuperOrders]:
    await find(db, number)
    o = next(iter(await lock_orders(db, [order_id])), None)
    if not o or o.super_order != number:
        raise missing("Замовлення немає у зведеному")
    s = await leave(db, user, o)
    await db.commit()
    return s


async def disband(db: AsyncSession, user: Users, number: str) -> None:
    s, orders = await locked(db, number)
    _open_only(s)
    if await _ever_paid(db, number):
        raise conflict(f"{number} має скасовані надходження: його не розформувати")
    for o in orders:
        o.super_order = None
        log(db, o, user, "documents", f"Зведене {number} розформовано")
    await db.flush()
    await db.delete(s)
    await db.commit()


async def collect(db: AsyncSession, o: Orders) -> None:
    """Orders of a payer with a contract are collected by themselves: into the newest open document of the payer, or
    into a new one with the condition of the contract. `o` is locked or new. Without commit."""
    v = await terms.valid_of(db, terms.buyer_of(o))
    # the other terms are paid order by order
    if not v or not v.rule or o.payment_status == "paid" or o.total <= 0 or join_block(o) or await order_money.received(db, o.id) > 0:
        return
    b = await buyer_to_write(db, terms.buyer_of(o))
    note = f" · за договором № {v.contract.number}"
    q = select(SuperOrders).where(terms.of_buyers(SuperOrders, [b.row.id]), SuperOrders.invoice_number.is_(None))
    q = q.order_by(SuperOrders.created_at.desc()).limit(1).with_for_update().execution_options(populate_existing=True)
    s = (await db.execute(q)).scalar_one_or_none()
    if s:
        event(db, s, full_name(SYSTEM), f"Додано {o.number}{note}")
    else:
        s = await _new(db, b, o.manager_name or "—")
        event(db, s, full_name(SYSTEM), f"Створено{note}", f"Замовлення: {o.number}")
    o.super_order = s.number
    log(db, o, SYSTEM, "documents", f"Додано у зведене {s.number} · за договором")
    await db.flush()


async def patch(db: AsyncSession, user: Users, number: str, b: MergedPatch) -> SuperOrders:
    s = await lock_doc(db, number)
    rule = b.rule.model_dump() if b.rule else None
    if rule and s.invoice:
        raise conflict("Рахунок уже виставлено: умова не змінюється")
    _check_rule(rule)
    if "title" in b.model_fields_set:
        s.title = b.title or None
    if b.manager_name:
        s.manager_name = b.manager_name
    if rule:
        s.rule = _own_rule(rule, await terms.valid_of(db, s.buyer_id))
    event(db, s, full_name(user), "Змінено реквізити")
    await db.commit()
    return s


# ---------------------------------------------------------------- the invoice

async def issue_invoice(db: AsyncSession, user: Users, number: str, b: InvoiceInput) -> SuperOrders:
    s, orders = await locked(db, number)
    if s.invoice:
        raise conflict(f"Рахунок {s.invoice_number} уже виставлено")
    companies = {c.id: c for c in await own_companies(db)}
    company = companies.get(b.company_id)
    if not company:
        raise bad("Виберіть організацію")
    m = (await sums(db, [number]))[number]
    if m.billed <= 0:
        raise conflict("Немає суми до сплати")
    if b.due_date < b.date:
        raise bad("«Сплатити до» раніше за дату рахунку")
    if "edo" in b.channels:
        raise conflict("Надсилання через Вчасно.ЕДО ще не працює")
    # frozen: the invoice was issued by this condition
    s.rule = _rule(s, await terms.valid_of(db, s.buyer_id))
    s.invoice_number = f"РФ-{await next_number(db, 'РФ'):05d}"
    s.invoice = {
        "companyId": str(company.id), "date": b.date.isoformat(), "dueDate": b.due_date.isoformat(), "amount": float(m.billed),
        "channels": list(dict.fromkeys(b.channels)), "sent": [], "sentAt": None, "problem": None,
    }
    for o in orders:
        # the company of the invoice sells the goods and gets the money
        if o.company_id != company.id and m.to_pay(o) > 0 and o.status not in DEAD:
            log_field(db, o, user, "Організація", short_name(companies[o.company_id]), short_name(company))
            o.company_id = company.id
        log(db, o, user, "documents", f"Рахунок {s.invoice_number} за зведеним {number}")
    event(db, s, full_name(user), f"Виставлено рахунок {s.invoice_number} · {money_text(m.billed)}")
    await db.commit()
    if b.channels:
        await _deliver(db, user, number)
    return await find(db, number)


async def refresh_invoice(db: AsyncSession, user: Users, number: str) -> SuperOrders:
    """The orders changed after the invoice: the same number, the new sum."""
    s, _ = await locked(db, number)
    if not s.invoice:
        raise conflict("Рахунок ще не виставлено")
    m = (await sums(db, [number]))[number]
    if m.billed < m.paid:
        raise conflict("Сума замовлень менша за отриману: оформіть повернення")
    old = s.invoice["amount"]
    s.invoice = {**s.invoice, "amount": float(m.billed)}
    event(db, s, full_name(user), f"Оновлено рахунок {s.invoice_number}", f"{money_text(old)} → {money_text(m.billed)}")
    await db.commit()
    return s


async def send_again(db: AsyncSession, user: Users, number: str) -> SuperOrders:
    s = await find(db, number)
    if not s.invoice:
        raise conflict("Рахунок ще не виставлено")
    if not s.invoice["channels"]:
        raise conflict("Немає каналу для надсилання")
    if cents(s.invoice["amount"]) != (await sums(db, [number]))[number].billed:
        raise conflict("Сума замовлень змінилась: спершу оновіть рахунок")
    await _deliver(db, user, number, again=True)
    s = await find(db, number)
    if s.invoice and s.invoice["problem"]:
        raise conflict(s.invoice["problem"])
    return s


async def _deliver(db: AsyncSession, user: Users, number: str, again: bool = False) -> None:
    """The invoice stays issued whatever happens to the letter: the problem is written down and shown. Nothing is locked."""
    s = await find(db, number)
    wanted, title = list(s.invoice["channels"]), f"Рахунок № {s.invoice_number}"  # type: ignore[index]
    payer_id = s.buyer_id
    data = await run_in_threadpool(pdf.invoice_pdf, await _paper(db, s))
    text = f"Добрий день!\n\nНадсилаємо рахунок № {s.invoice_number} на {money_text(s.invoice['amount'])}. Файл у вкладенні."  # type: ignore[index]
    sent, problems = [], []
    for channel in wanted:
        # read again: a mistake of the channel before it rolls everything back
        b = (await buyers_by(db, [payer_id]))[payer_id]
        try:
            if channel == "email":
                box = await channels.box_of(db)
                if not box or not b.email:
                    raise NotSent("Пошту не підключено" if not box else "У клієнта немає e-mail")
                sender, to = await channels.sender_of(db), b.email
                await db.commit()
                await run_in_threadpool(send_pdf, box, sender, to, title, text, data)
            else:
                if not b.contact:
                    raise NotSent("У клієнта немає контакту")
                c, i = await chats.identity_for(db, b.contact, channel)
                file = await keep_bytes(db, pdf.file_name(title), "application/pdf", data)
                gone = await chats.send(db, c, i, text, author=user, file=file)
                if gone.state == "unknown":
                    raise Unknown
            sent.append(channel)
        except NotSent as e:
            problems.append(f"{CHANNEL[channel]}: {e or 'не надіслано'}")
        except Unknown:
            problems.append(f"{CHANNEL[channel]}: невідомо, чи дійшло до клієнта")
        except Exception as e:
            # the invoice is already in the base: a mistake of a channel must not hide it
            logger.exception("Invoice of a super-order was not sent")
            await db.rollback()
            problems.append(f"{CHANNEL[channel]}: {getattr(e, 'detail', 'не надіслано')}")
    s = await lock_doc(db, number)
    if not s.invoice:
        return
    problem = "; ".join(problems) or None
    known = [c for c in wanted if c in sent or c in s.invoice["sent"]]
    s.invoice = {**s.invoice, "sent": known, "sentAt": utcnow().isoformat() if sent else s.invoice["sentAt"], "problem": problem}
    if sent:
        what = "надіслано ще раз" if again else "надіслано"
        event(db, s, full_name(user), f"Рахунок {s.invoice_number} {what}", f"Надіслано: {', '.join(CHANNEL[x] for x in sent)}")
    if problem:
        event(db, s, full_name(user), f"Рахунок {s.invoice_number} не надіслано", problem)
    await db.commit()


async def _paper(db: AsyncSession, s: SuperOrders) -> dict[str, Any]:
    from src.services import order_docs

    pack = await order_docs.merged_pack(db, s)
    d, x = pack["docs"][0], s.invoice
    seller = next(c for c in pack["sellers"] if str(c["id"]) == x["companyId"])  # type: ignore[index]
    buyer = d["buyer"]
    part = lambda *xs: ", ".join(x for x in xs if x)  # noqa: E731
    vat = "без ПДВ"
    if seller["vat"]:
        vat = f"зокрема ПДВ 20 %: {money_text(cents(d['total']) / 6)}"
    return {
        "title": f"Рахунок-фактура № {s.invoice_number} від {day_text(datetime.fromisoformat(x['date']).date())}",  # type: ignore[index]
        "seller": "Продавець: " + part(
            seller["fullName"], f"{seller['codeLabel']} {seller['code']}", seller["vat"] and f"ІПН {seller['vatCode']}", seller["address"],
            seller["accounts"] and f"IBAN {seller['accounts'][0]}", seller["taxText"],
        ),
        "buyer": "Покупець: " + part(buyer["name"], buyer["code"] and f"код {buyer['code']}", buyer["address"]),
        "basis": f"Договір № {buyer['contract']}" if buyer["contract"] else "",
        "head": ("№", "Замовлення", "Товар", "К-сть", "Од.", "Сума, ₴"),
        "rows": [
            (str(n), line["order"], line["name"], str(line["quantity"]), line["unit"], money_text(line["sum"]).removesuffix("\u00a0₴"))
            for n, line in enumerate(d["lines"], 1)
        ],
        "total": f"Разом до сплати: {money_text(d['total'])}, {vat}",
        "note": f"Сплатити до {day_text(datetime.fromisoformat(x['dueDate']).date())}. У призначенні платежу вкажіть № {s.invoice_number}.",  # type: ignore[index]
        "signer": f"{seller['signerPost']} {seller['signer']}",
    }


async def cancel_invoice(db: AsyncSession, user: Users, number: str) -> SuperOrders:
    s, orders = await locked(db, number)
    if not s.invoice:
        raise conflict("Рахунок ще не виставлено")
    if await payments_of(db, number):
        raise conflict("Є надходження: рахунок не скасувати")
    event(db, s, full_name(user), f"Скасовано рахунок {s.invoice_number}")
    for o in orders:
        log(db, o, user, "documents", f"Скасовано рахунок {s.invoice_number} за зведеним {number}")
    s.rule = _own_rule(s.rule, await terms.valid_of(db, s.buyer_id))
    s.invoice, s.invoice_number = None, None
    await db.commit()
    return s


# ---------------------------------------------------------------- payments

async def credit(
    db: AsyncSession, user: Users, s: SuperOrders, method: str, amount: Decimal, at: datetime, key: Optional[str] = None,
    external_id: Optional[str] = None, operation_id: Optional[uuid.UUID] = None, company_id: Optional[uuid.UUID] = None,
) -> SuperOrderPayments:
    """`s` and its orders are locked, the sum is checked. The money closes the oldest orders first. Without commit."""
    m = (await sums(db, [s.number]))[s.number]
    p = SuperOrderPayments(
        id=uuid.uuid4(), key=key, number=f"НР-{await next_number(db, 'НР'):05d}", super_order=s.number,
        company_id=company_id or uuid.UUID(s.invoice["companyId"]), method=method, amount=amount, at=at,  # type: ignore[index]
        posting=order_money.posting_of(user), operation_id=operation_id,
    )
    db.add(p)
    await db.flush()
    left, closed, part = amount, [], 0
    for o in reversed(m.counted):
        share = min(left, m.left(o))
        if share <= 0:
            continue
        part += 1
        left -= share
        if share == m.left(o):
            closed.append(o.number)
        await order_money.credit_part(db, user, o, p, part, share, external_id)
    event(
        db, s, full_name(user), f"Надходження {p.number} · {METHOD[method]} · {money_text(amount)}", f"Закрито {', '.join(closed)}" if closed else ""
    )
    await db.flush()
    return p


async def due_of(db: AsyncSession, s: SuperOrders) -> Decimal:
    """Only an invoice is paid."""
    return (await sums(db, [s.number]))[s.number].due if s.invoice else ZERO


async def add_payment(db: AsyncSession, user: Users, number: str, b: MergedPaymentInput) -> SuperOrders:
    s, _ = await locked(db, number)
    if b.key:
        same = (await db.execute(select(SuperOrderPayments).where(SuperOrderPayments.key == b.key))).scalar_one_or_none()
        if same and same.super_order == number:
            return s
        if same:
            raise conflict("Оновіть сторінку й проведіть оплату ще раз")
    if b.method not in await order_money.ways_on(db):
        raise conflict(f"{METHOD[b.method]}: модуль вимкнено")
    if not s.invoice:
        raise conflict("Спершу виставте рахунок")
    company = await db.get(OwnCompanies, uuid.UUID(s.invoice["companyId"]))
    if not takes(company, b.method):
        raise conflict("Ця організація приймає лише оплату на рахунок")
    amount, due = cents(b.amount), await due_of(db, s)
    if amount <= 0:
        raise bad("Вкажіть суму")
    if amount > due:
        raise bad(f"До сплати лишилось {money_text(due)}")
    if b.date > today():
        raise bad("Дата оплати ще не настала")
    now = utcnow().astimezone(KYIV)
    await credit(db, user, s, b.method, amount, datetime.combine(b.date, now.timetz()), b.key)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise conflict("Оплату вже проведено. Оновіть сторінку")
    return s


async def cancel(db: AsyncSession, user: Users, s: SuperOrders, p: SuperOrderPayments, reason: str, from_bank: bool = False) -> None:
    """All its parts at once; `s` and its orders are locked. Without commit."""
    if p.canceled:
        raise conflict("Оплату вже скасовано")
    if not reason:
        raise bad("Вкажіть причину")
    parts = (await db.execute(select(OrderPayments).where(OrderPayments.super_payment_id == p.id).order_by(OrderPayments.number))).scalars().all()
    orders = {o.id: o for o in (await db.execute(select(Orders).where(Orders.id.in_([x.order_id for x in parts])))).scalars()}
    for x in parts:
        await order_money.cancel_payment(db, user, orders[x.order_id], x, reason, from_bank, whole=True)
    p.canceled = order_money.posting_of(user, reason)
    event(db, s, full_name(user), f"Скасовано {p.number} · {money_text(p.amount)}", reason)
    await db.flush()


async def cancel_payment(db: AsyncSession, user: Users, number: str, payment_id: uuid.UUID, reason: str) -> SuperOrders:
    s, _ = await locked(db, number)
    p = await db.get(SuperOrderPayments, payment_id, populate_existing=True)
    if not p or p.super_order != number:
        raise missing("Оплату не знайдено")
    if p.operation_id:
        raise conflict("Оплата є у виписці: скасуйте рознесення в «Банку»")
    await cancel(db, user, s, p, reason)
    await db.commit()
    return s
