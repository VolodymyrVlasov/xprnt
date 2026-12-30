"""What every part of «Замовлення» needs: numbers, who sees an order, its history and the look of an order."""
import uuid
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Iterable, Optional

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.client import ClientCompanies
from src.models.order import OrderComments, OrderCounters, OrderEvents, OrderItems, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.order import Delivery, OrderOut
from src.services.access import aware, full_name, role_of
from src.services.production import executors_of
from src.services.rights import has_right
from src.services.staff import KYIV, conflict, missing, my_branches

NO_ORDER = "Замовлення не знайдено"
FOREIGN = "Замовлення іншої філії можна лише переглядати"
PERSONAL = "приватна особа"
OFFICE = ("admin", "manager")
ROLE_TITLE = {"admin": "адміністратор", "manager": "менеджер", "prepress": "допечатка", "postpress": "післядрук"}
METHOD = {"cash": "Готівка", "card": "Термінал", "liqpay": "LiqPay", "monopay": "Monopay", "bank": "Безготівка"}


def forbidden(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, detail)


def cents(value: Any) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"), ROUND_HALF_UP)


def split_sum(total: Decimal, weights: list[Decimal]) -> list[Decimal]:
    """Splits a sum by weights to a kopeck: the last part takes the rest."""
    whole, left, out = sum(weights), total, []
    for n, w in enumerate(weights):
        part = left if n == len(weights) - 1 else cents(total * w / whole) if whole > 0 else cents(0)
        left -= part
        out.append(part)
    return out


def money_text(value: Any) -> str:
    """«1 480,00 ₴», with spaces that do not break the line."""
    return f"{cents(value):,.2f}".replace(",", "\u00a0").replace(".", ",") + "\u00a0₴"


def day_text(at: datetime | date) -> str:
    return (aware(at).astimezone(KYIV) if isinstance(at, datetime) else at).strftime("%d.%m.%Y")


def moment_text(at: Optional[datetime], has_time: bool = True) -> str:
    if not at:
        return "—"
    return aware(at).astimezone(KYIV).strftime("%d.%m.%Y %H:%M") if has_time else day_text(at)


async def next_number(db: AsyncSession, key: str) -> int:
    """The row of the counter is locked till the commit, so two orders never get one number."""
    counter = update(OrderCounters).where(OrderCounters.key == key).values(last=OrderCounters.last + 1)
    last = (await db.execute(counter.returning(OrderCounters.last))).scalar_one_or_none()
    if last is None:
        # the migration makes the rows, only a base made without it has none
        db.add(OrderCounters(key=key, last=1))
        await db.flush()
        return 1
    return last


# ---------------------------------------------------------------- who sees what

async def sees_prices(db: AsyncSession, user: Users) -> bool:
    return await has_right(db, user, "fin:prices")


async def visible_ids(db: AsyncSession, user: Users) -> set[uuid.UUID]:
    return {b.id for b in (await my_branches(db, user))[0]}


def in_branches(ids: Iterable[Any]) -> ColumnElement[bool]:
    """An order belongs to the branch that hands it over and to the one that makes it."""
    ids = [uuid.UUID(str(i)) for i in ids]
    return or_(Orders.branch_id.in_(ids), Orders.production_branch_id.in_(ids))


async def is_mine(db: AsyncSession, user: Users, o: Orders) -> bool:
    return bool({o.branch_id, o.production_branch_id} & await visible_ids(db, user))


def _by_ref(ref: str) -> ColumnElement[bool]:
    try:
        return Orders.id == uuid.UUID(ref)
    except ValueError:
        return Orders.number == ref


async def find_order(db: AsyncSession, ref: str) -> Orders:
    """By id or by number."""
    o = (await db.execute(select(Orders).where(_by_ref(ref)))).scalar_one_or_none()
    if not o:
        raise missing(NO_ORDER)
    return o


async def order_to_write(db: AsyncSession, user: Users, ref: str, office: bool = False) -> Orders:
    """Locked till the commit. `office` — only for the admin and the manager."""
    # not FOR UPDATE: that would wait for a receipt being issued now, which writes into the history of the order
    q = select(Orders).where(_by_ref(ref)).with_for_update(key_share=True).execution_options(populate_existing=True)
    o = (await db.execute(q)).scalar_one_or_none()
    if not o:
        raise missing(NO_ORDER)
    if office and role_of(user) not in OFFICE:
        raise forbidden("Недостатньо прав")
    if not await is_mine(db, user, o):
        raise forbidden(FOREIGN)
    return o


def waits_merged(o: Orders) -> bool:
    """The money of this order comes through its super-order."""
    return o.super_order is not None and o.payment_status != "paid"


# ---------------------------------------------------------------- history

def log(db: AsyncSession, o: Orders, user: Users, group: str, text: str, **data: Any) -> None:
    db.add(
        OrderEvents(
            order_id=o.id, author_id=user.id, author=full_name(user), role=ROLE_TITLE.get(role_of(user), "").capitalize(),
            group=group, text=text, data={k: v for k, v in data.items() if v},
        )
    )


def service_log(db: AsyncSession, o: Orders, service: str, group: str, text: str, **data: Any) -> None:
    """An event nobody has clicked: a service has told it."""
    db.add(OrderEvents(order_id=o.id, author=service, role="", group=group, text=text, data={k: v for k, v in data.items() if v}))


def service_comment(db: AsyncSession, o: Orders, service: str, text: str) -> None:
    db.add(OrderComments(id=uuid.uuid4(), order_id=o.id, author=service, role="", text=text, system=True))


def log_field(db: AsyncSession, o: Orders, user: Users, label: str, old: str, new: str, group: str = "status") -> None:
    if old != new:
        log(db, o, user, group, f"Змінено поле «{label}»", old=old, new=new)


def add_comment(
    db: AsyncSession, o: Orders, user: Users, text: str, file: Optional[dict] = None, system: bool = False
) -> OrderComments:
    c = OrderComments(
        id=uuid.uuid4(), order_id=o.id, author_id=user.id, author=full_name(user), role=ROLE_TITLE.get(role_of(user), ""),
        text=text, file=file, system=system,
    )
    db.add(c)
    return c


# ---------------------------------------------------------------- own companies

def short_name(c: OwnCompanies) -> str:
    """«ФОП Прізвище І. Б.», «ТОВ «НАЗВА»»"""
    if c.form == "tov":
        return f"ТОВ «{c.name.strip()}»"
    last, *rest = c.name.split() or [""]
    return " ".join(x for x in ("ФОП", last, *(f"{w[0]}." for w in rest)) if x)


def takes(c: OwnCompanies, method: str) -> bool:
    """A company without a cash register takes only transfers to its account."""
    return c.retail or method == "bank"


async def own_companies(db: AsyncSession) -> list[OwnCompanies]:
    return list((await db.execute(select(OwnCompanies).order_by(OwnCompanies.created_at))).scalars())


async def seller_for(db: AsyncSession, company_id: Optional[uuid.UUID], method: str) -> OwnCompanies:
    """The chosen company, or the main one that can take this way of payment."""
    rows = await own_companies(db)
    if not rows:
        raise conflict("Спершу додайте свою компанію в розділі «Компанії»")
    if company_id:
        c = next((x for x in rows if x.id == company_id), None)
    else:
        able = [x for x in rows if takes(x, method)]
        c = next((x for x in able if x.is_default), able[0] if able else None)
    if not c or not takes(c, method):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Ця організація приймає лише оплату на рахунок")
    return c


# ---------------------------------------------------------------- the look of an order

def summary_of(items: Iterable[OrderItems]) -> str:
    return "; ".join(f"{i.name} · {i.qty} {i.unit}" for i in items)


async def edo_of(db: AsyncSession, orders: Iterable[Orders]) -> set[uuid.UUID]:
    """Payers that take documents in Вчасно.ЕДО."""
    ids = {o.payer_id for o in orders if o.payer_id}
    if not ids:
        return set()
    found = await db.execute(select(ClientCompanies.id).where(ClientCompanies.id.in_(ids), ClientCompanies.edo))
    return set(found.scalars())


def order_values(o: Orders, prices: bool, edo: set[uuid.UUID]) -> dict[str, Any]:
    """Without the right to see prices there is no sum in the answer at all."""
    at = {k: aware(v) if (v := getattr(o, k)) else None for k in ("finish_at", "created_at", "ready_at", "done_at")}
    reprint = o.reprint and {**o.reprint, "loss": o.reprint.get("loss", 0) if prices else 0}
    return {
        **{k: getattr(o, k) for k in (
            "id", "source", "number", "contact_id", "company_id", "branch_id", "production_branch_id", "manager_id",
            "manager_name", "status", "payment_status", "payment_method", "channel", "summary", "deadline_has_time",
            "canceled_from", "auto_started",
        )},
        **at,
        "baf": {**o.baf, "paid": float(o.baf_paid) if prices else 0, "discount": o.baf.get("discount", 0) if prices else 0} if o.baf else None,
        "order_number_id": o.number_id,
        "super_order_id": o.super_order,
        "customer_id": o.payer_id or o.contact_id,
        "customer_name": o.payer_name or o.contact_name,
        "contact_name": o.contact_name if o.payer_id else PERSONAL,
        "payer_company_id": o.payer_id,
        "seller_id": o.company_id,
        "total_price": f"{o.total if prices else 0:.2f}",
        "delivery": Delivery(**o.delivery),
        "is_urgent": o.urgent,
        "is_reprint": o.reprint is not None,
        "reprint_of": reprint,
        "vchasno": o.payer_id in edo,
    }


def makers(people: dict[uuid.UUID, str]) -> dict[str, list[str]]:
    return {"executor_ids": [str(i) for i in people], "executor_names": list(people.values())}


async def orders_out(db: AsyncSession, user: Users, orders: list[Orders]) -> list[OrderOut]:
    prices, edo, people = await sees_prices(db, user), await edo_of(db, orders), await executors_of(db, orders)
    return [OrderOut(**order_values(o, prices, edo), **makers(people.get(o.id, {}))) for o in orders]
