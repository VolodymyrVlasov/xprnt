"""Return of an order: chosen items or all of them, on the basis of its receipts. The money goes back the way it came."""
import uuid
from decimal import ROUND_FLOOR, Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.baf import BafRefunds
from src.models.money import PaymentRefunds, Receipts
from src.models.order import OrderPayments, Orders
from src.models.user import Users
from src.schemas.money import ReturnInput
from src.services import acquiring
from src.services.access import utcnow
from src.services.order_base import METHOD, cents, log, money_text, next_number, split_sum
from src.services.order_money import baf_method, baf_refunds, follow_money, needs_receipt, posting_of, refunds_of
from src.services.order_states import stage
from src.services.receipts import draft, need_cash, receipt_line, register_of, send
from src.services.staff import bad, conflict

ZERO = Decimal(0)


def made_state(status: str, ready: bool) -> str:
    """What is made is given back only by an explicit choice."""
    if status == "returned" or stage(status) >= stage("done"):
        return "made"
    if stage(status) < stage("printing"):
        return "new"
    return "made" if ready else "started"


async def _receipts(db: AsyncSession, o: Orders) -> list[Receipts]:
    q = select(Receipts).where(Receipts.order_id == o.id).order_by(Receipts.at, Receipts.created_at)
    return list((await db.execute(q.execution_options(populate_existing=True))).scalars())


def left_of(sale: Receipts, all_: list[Receipts]) -> Decimal:
    """How much of a receipt may still be returned; a return that is not issued yet has taken its part."""
    if sale.kind != "sale" or sale.state != "done":
        return ZERO
    return cents(sale.amount) - sum((cents(r.amount) for r in all_ if r.source_id == sale.id), ZERO)


async def returnable(db: AsyncSession, o: Orders) -> dict[str, Any]:
    """The receipts are split by the items: a discount of the order falls on all of them."""
    all_ = await _receipts(db, o)
    sales = [r for r in all_ if r.kind == "sale" and r.state == "done"]
    old = (await baf_refunds(db, [o.id])).get(o.id, [])
    carried = cents(o.baf_paid or 0)
    # a return of money of BAF without a receipt keeps its lines itself
    back = [line for r in [*(x for x in all_ if x.kind == "return"), *old] for line in r.returned or []]
    values = split_sum(sum((cents(r.amount) for r in sales), carried), [cents(i.price) - cents(i.discount) for i in o.items])
    lines = []
    for i, value in zip(o.items, values):
        mine = [x for x in back if x["itemId"] == str(i.id)]
        left = max(0, i.qty - sum(x["quantity"] for x in mine))
        spent = sum((cents(x["sum"]) for x in mine if x.get("materials")), ZERO)
        lines.append({
            "id": i.id, "name": i.name, "unit": i.unit, "quantity": i.qty, "left": left, "value": value,
            "rest": max(ZERO, value * left / i.qty - spent), "made": made_state(o.canceled_from or o.status, i.ready),
        })
    sources = [{"id": r.id, "number": r.number, "method": r.method, "left": left_of(r, all_)} for r in sales]
    if carried:
        sources.append({
            "id": "baf", "number": o.baf["number"], "method": baf_method(o),
            "left": max(ZERO, carried - sum((cents(x.amount) for x in old), ZERO)), "baf": True,
        })
    return {
        "orderId": o.id, "number": o.number, "left": sum((s["left"] for s in sources), ZERO), "lines": lines,
        "sources": [s for s in sources if s["left"] > 0],
    }


def _pieces(line: dict[str, Any], n: int) -> Decimal:
    """For `n` pieces; materials returned before are not paid twice."""
    return min(line["rest"], line["value"] * n / line["quantity"])


def _count(n: int) -> str:
    return f"{n:,}".replace(",", "\u00a0")


def _chosen(base: dict[str, Any], b: ReturnInput) -> tuple[Decimal, list[dict[str, Any]]]:
    """The sum and the lines of the receipt, checked."""
    lines = {str(x["id"]): x for x in base["lines"]}
    picked: dict[str, int] = {}
    materials: dict[str, Decimal] = {}
    for i in b.items:
        x = lines.get(i.id)
        if not x:
            raise bad("Виробу немає в замовленні")
        if i.quantity < 0 or not (i.quantity or i.materials) or i.id in picked:
            raise bad(f"{x['name']}: вкажіть кількість")
        if i.quantity > x["left"]:
            raise bad(f"{x['name']}: повернути можна до {_count(x['left'])} {x['unit']}" if x["left"] else f"{x['name']}: уже повернено")
        picked[i.id] = i.quantity
        if i.materials is None:
            continue
        if x["made"] != "started":
            raise bad(f"{x['name']}: матеріали повертаються лише за розпочатий виріб")
        most = (x["rest"] - _pieces(x, i.quantity)).quantize(Decimal("0.01"), ROUND_FLOOR)
        sum_ = cents(i.materials)
        if not 0 < sum_ <= most:
            raise bad(f"{x['name']}: за матеріали можна повернути до {money_text(most)}")
        materials[i.id] = sum_
    if not picked:
        raise bad("Виберіть вироби")
    if not b.reason:
        raise bad("Вкажіть причину")
    out = []
    for i, x in lines.items():
        if picked.get(i):
            out.append({"itemId": i, "name": x["name"], "quantity": picked[i], "sum": _pieces(x, picked[i])})
        if i in materials:
            out.append({"itemId": i, "name": f"{x['name']}, невикористані матеріали", "quantity": 0, "sum": materials[i], "materials": True})
    # everything that is left gives all the money that is left
    whole = all(picked.get(i, 0) == x["left"] for i, x in lines.items())
    total = base["left"] if whole else min(base["left"], cents(sum((x["sum"] for x in out), ZERO)))
    if total <= 0:
        raise bad("Вибрані вироби нічого не коштують")
    parts = split_sum(total, [x["sum"] for x in out])
    return total, [{**x, "sum": part} for x, part in zip(out, parts)]


def _take(lines: list[dict[str, Any]], amount: Decimal) -> list[dict[str, Any]]:
    """Lines for this sum; the pieces of a line split between two receipts are counted in the first one."""
    out = []
    for x in lines:
        part = min(amount, x["sum"])
        if part <= 0:
            continue
        out.append({**x, "sum": part})
        x["sum"], x["quantity"] = x["sum"] - part, 0
        amount -= part
    return out


async def _parts(db: AsyncSession, o: Orders, method: str, amount: Decimal) -> list[tuple[uuid.UUID, Decimal]]:
    """Payment → how much of it goes back; the sum may be collected from several payments."""
    q = select(OrderPayments).where(OrderPayments.order_id == o.id, OrderPayments.method == method, OrderPayments.canceled.is_(None))
    payments = list((await db.execute(q.order_by(OrderPayments.at, OrderPayments.number))).scalars())
    back = await refunds_of(db, [p.id for p in payments])
    out = []
    for p in payments:
        part = min(amount, cents(p.amount) - sum((cents(r.amount) for r in back.get(p.id, [])), ZERO))
        if part > 0:
            out.append((p.id, part))
            amount -= part
    if amount > 0:
        raise conflict("Оплат цього способу менше, ніж чеків: перевірте оплати замовлення")
    return out


async def _refund(db: AsyncSession, who: Users, o: Orders, method: str, amount: Decimal, reason: str) -> None:
    for payment_id, part in await _parts(db, o, method, amount):
        number = f"ПП-{await next_number(db, 'ПП'):05d}"
        db.add(PaymentRefunds(id=uuid.uuid4(), number=number, payment_id=payment_id, amount=part, at=utcnow(), posting=posting_of(who, reason)))


async def return_order(db: AsyncSession, who: Users, o: Orders, b: ReturnInput) -> list[Receipts]:
    """`o` is locked. LiqPay and monopay are asked for the money first; then the money and the receipts are written at once,
    and the receipts go to the register."""
    if b.key:
        q = select(Receipts).where(Receipts.key == b.key, Receipts.kind == "return", Receipts.order_id == o.id)
        if same := list((await db.execute(q)).scalars()):
            return same
        q = select(BafRefunds.id).where(BafRefunds.key == b.key, BafRefunds.order_id == o.id)
        if (await db.execute(q.limit(1))).first():
            return []
    base = await returnable(db, o)
    if base["left"] <= 0:
        sold = select(Receipts.id).where(Receipts.order_id == o.id, Receipts.kind == "sale", Receipts.state == "done")
        returned = (await db.execute(sold.limit(1))).first() or (await baf_refunds(db, [o.id]))
        raise conflict("Чек уже повернено" if returned else "Чека продажу немає")
    total, lines = _chosen(base, b)
    plan, rest = [], total
    for s in base["sources"]:
        part = min(rest, s["left"])
        rest -= part
        if part > 0:
            plan.append((s, part))
    cash = sum((part for s, part in plan if s["method"] == "cash"), ZERO)
    if cash > 0:
        await need_cash(db, await register_of(db, o.company_id, o.branch_id, lock=True), cash)
    by_method: dict[str, Decimal] = {}
    for s, part in plan:
        # what was paid in BAF is not known to the service of today: it is given back by hand
        if not s.get("baf"):
            by_method[s["method"]] = by_method.get(s["method"], ZERO) + part
    needs = {i: part for m, amount in by_method.items() if m in acquiring.SERVICES for i, part in await _parts(db, o, m, amount)}
    if needs and not await acquiring.give_back(db, who, o, b.model_dump(mode="json"), needs):
        # the service has given it back; the order may have changed meanwhile, so everything is checked again
        return await return_order(db, who, await acquiring.lock_order(db, o.id), b)
    sales = {r.id: r for r in await _receipts(db, o)}
    made = []
    for s, part in plan:
        mine = _take(lines, part)
        returned = [{**x, "sum": float(x["sum"])} for x in mine]
        old = s.get("baf")
        receipt = needs_receipt(s["method"])
        if old:
            db.add(BafRefunds(
                id=uuid.uuid4(), key=b.key, number=f"ПП-{await next_number(db, 'ПП'):05d}", order_id=o.id, company_id=o.company_id,
                method=s["method"], amount=part, at=utcnow(), posting=posting_of(who, b.reason), returned=[] if receipt else returned,
            ))
        else:
            await _refund(db, who, o, s["method"], part, b.reason)
        if not receipt:
            continue
        sale = None if old else sales[s["id"]]
        r = draft(
            who, b.reason, key=b.key, kind="return", company_id=sale.company_id if sale else o.company_id,
            branch_id=sale.branch_id if sale else o.branch_id, order_id=o.id,
            source_id=sale.id if sale else None, baf=s["number"] if old else None, method=s["method"], amount=part, comment=b.comment,
            returned=returned,
            lines=[receipt_line(x["name"], x["quantity"] or 1, x["sum"]) for x in mine],
        )
        db.add(r)
        await db.flush()
        made.append(r.id)
    ways = ", ".join(dict.fromkeys(METHOD[s["method"]] for s, _ in plan))
    log(db, o, who, "payment", f"Повернено {money_text(total)} · {ways} · {b.reason}")
    await db.flush()
    await follow_money(db, who, o)
    await db.commit()
    return [await send(db, i, who) for i in made]
