"""What the contract of a buyer lets today: who may start unpaid and how much a buyer owes.

A contract gives its terms only when it is signed and has not ended; without one the public offer is in force: everything
is paid before the work.
"""
import uuid
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Iterable, Optional

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.contract import Contracts
from src.models.order import OrderPayments, Orders
from src.services.contract_text import limit_text, pay_text, rule_of, state_on, terms_on
from src.services.order_base import cents, day_text, money_text
from src.services.order_states import DEAD, NO_MONEY, QUOTES
from src.services.staff import today

ZERO = Decimal(0)
VALID = ("signed", "soon")
NOT_SOLD = (*QUOTES, *DEAD)


@dataclass(frozen=True)
class Block:
    """Why an unpaid order does not start; `admin_may` — the admin lets it go all the same."""

    text: str
    admin_may: bool = False


@dataclass(frozen=True)
class Valid:
    contract: Contracts
    terms: dict

    @property
    def pay(self) -> dict:
        return self.terms["pay"]

    @property
    def rule(self) -> Optional[dict]:
        return rule_of(self.pay)


def buyer_of(o: Orders) -> uuid.UUID:
    """The payer, or the contact that pays personally."""
    return o.payer_id or o.contact_id  # type: ignore[return-value]


def of_buyers(model: Any, ids: Iterable[uuid.UUID]) -> Any:
    """Rows with `payer_id` and `contact_id` whose buyer is one of these."""
    ids = list(ids)
    return or_(model.payer_id.in_(ids), model.payer_id.is_(None) & model.contact_id.in_(ids))


async def valid(db: AsyncSession, buyers: Iterable[uuid.UUID]) -> dict[uuid.UUID, Valid]:
    ids = {b for b in buyers if b}
    if not ids:
        return {}
    day = today().isoformat()
    found = await db.execute(select(Contracts).where(of_buyers(Contracts, ids), Contracts.state == "signed"))
    out = {}
    for c in found.scalars():
        values = c.values()
        if state_on(values, day, 0) in VALID:
            out[c.buyer_id] = Valid(c, terms_on(values, day))
    return out


async def valid_of(db: AsyncSession, buyer: uuid.UUID) -> Optional[Valid]:
    return (await valid(db, [buyer])).get(buyer)


async def dues(db: AsyncSession, buyers: Iterable[uuid.UUID]) -> list[tuple[Orders, Decimal]]:
    """Orders that are not paid in full: with contracts they may be at any stage."""
    ids = {b for b in buyers if b}
    if not ids:
        return []
    paid = (
        select(OrderPayments.order_id.label("order"), func.sum(OrderPayments.amount).label("sum"))
        .where(OrderPayments.canceled.is_(None)).group_by(OrderPayments.order_id).subquery()
    )
    left = Orders.total - func.coalesce(paid.c.sum, 0) - Orders.baf_paid
    q = select(Orders, left).outerjoin(paid, paid.c.order == Orders.id).order_by(Orders.created_at)
    found = await db.execute(q.where(of_buyers(Orders, ids), Orders.status.not_in(NOT_SOLD), left > 0))
    return [(o, cents(due)) for o, due in found.all()]


async def debts(db: AsyncSession, buyers: Iterable[uuid.UUID]) -> dict[uuid.UUID, Decimal]:
    out: dict[uuid.UUID, Decimal] = {}
    for o, due in await dues(db, buyers):
        out[buyer_of(o)] = out.get(buyer_of(o), ZERO) + due
    return out


def on_contract(v: Optional[Valid]) -> bool:
    return v is not None and v.pay["kind"] != "prepay"


async def start_blocks(db: AsyncSession, orders: Iterable[Orders]) -> dict[uuid.UUID, Block]:
    """Orders that may not start now; the others may."""
    unpaid = [o for o in orders if o.payment_status != "paid" and o.total > 0]
    under = await valid(db, {buyer_of(o) for o in unpaid})
    debt = await debts(db, {b for b, v in under.items() if on_contract(v)})
    parts = [o.id for o in unpaid if (v := under.get(buyer_of(o))) and v.pay["kind"] == "parts"]
    q = select(OrderPayments.order_id, func.sum(OrderPayments.amount)).group_by(OrderPayments.order_id)
    q = q.where(OrderPayments.order_id.in_(parts), OrderPayments.canceled.is_(None))
    got = dict((await db.execute(q)).tuples().all()) if parts else {}
    out = {}
    for o in unpaid:
        v = under.get(buyer_of(o))
        if not v:
            out[o.id] = Block(NO_MONEY)
        elif v.pay["kind"] == "prepay":
            out[o.id] = Block("Немає оплати (за договором передоплата 100 %)")
        elif v.pay["kind"] == "parts" and cents(got.get(o.id, 0)) + cents(o.baf_paid or 0) < (need := cents(o.total * v.pay["advance"] / 100)):
            out[o.id] = Block(f"Наперед потрібно {money_text(need)} ({v.pay['advance']} %)")
        elif debt.get(buyer_of(o), ZERO) > cents(v.terms["limit"]):
            out[o.id] = Block(limit_text(debt[buyer_of(o)], v.terms["limit"]), admin_may=True)
    return out


def card(v: Optional[Valid]) -> Optional[dict[str, Any]]:
    """The contract in the card of a client."""
    if not v:
        return None
    c = v.contract
    return {
        "id": str(c.id), "type": "standard", "number": f"№ {c.number}", "date": day_text(c.date), "terms": pay_text(v.pay),
        "limit": v.terms["limit"], "billing": v.rule, "pay": v.pay, "sellerId": str(c.seller_id),
    }
