"""Money of an order. A person posts it by hand; receipts, services and the bank come with «Каса» and «Банк».

The same rules as admin-v2 mocks/moneyStore.ts: a payment is never made twice, never deleted, and the state of the
order follows from the money.
"""
import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.order import OrderPayments, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.order import OrderMoney, Payment, PaymentInput
from src.services.access import aware, full_name, utcnow
from src.services.order_base import METHOD, cents, log, moment_text, money_text, next_number, short_name, takes
from src.services.order_states import DEAD, stage
from src.services.production import ready_by_schedule
from src.services.staff import KYIV, bad, conflict


async def payments_of(db: AsyncSession, order_id: uuid.UUID) -> list[OrderPayments]:
    q = select(OrderPayments).where(OrderPayments.order_id == order_id).order_by(OrderPayments.at, OrderPayments.number)
    return list((await db.execute(q)).scalars())


async def received(db: AsyncSession, order_id: uuid.UUID) -> Decimal:
    q = select(func.coalesce(func.sum(OrderPayments.amount), 0))
    return cents((await db.execute(q.where(OrderPayments.order_id == order_id, OrderPayments.canceled.is_(None)))).scalar_one())


async def income_of(db: AsyncSession, companies: list[OwnCompanies], year: int) -> dict[uuid.UUID, Decimal]:
    """Money received in the year: the limit of the tax group is counted from it. `otherIncome` — what the system does not know."""
    start, end = datetime(year, 1, 1, tzinfo=KYIV), datetime(year + 1, 1, 1, tzinfo=KYIV)
    q = select(OrderPayments.company_id, func.sum(OrderPayments.amount)).group_by(OrderPayments.company_id)
    q = q.where(OrderPayments.canceled.is_(None), OrderPayments.at >= start, OrderPayments.at < end)
    got = dict((await db.execute(q)).tuples().all())
    other = {c.id: c.other_income["amount"] if c.other_income["year"] == year else 0 for c in companies}
    return {c.id: cents(got.get(c.id, 0)) + cents(other[c.id]) for c in companies}


def payment_out(p: OrderPayments) -> Payment:
    keys = ("id", "number", "order_id", "company_id", "method", "amount", "external_id", "posting", "canceled")
    return Payment(**{k: getattr(p, k) for k in keys}, at=aware(p.at))


async def money_of(db: AsyncSession, o: Orders) -> OrderMoney:
    company = await db.get(OwnCompanies, o.company_id)
    got = await received(db, o.id)
    return OrderMoney(
        order_id=o.id,
        number=o.number,
        client=o.payer_name or o.contact_name,
        company_id=o.company_id,
        company_name=short_name(company),
        method=o.payment_method,
        ways=[m for m in METHOD if takes(company, m)],
        total=o.total,
        received=got,
        due=max(Decimal(0), cents(o.total) - got),
        payments=[payment_out(p) for p in await payments_of(db, o.id)],
    )


def _posting(user: Users, reason: str) -> dict:
    out = {"author": full_name(user), "manual": True, "at": utcnow().isoformat()}
    return {**out, "reason": reason} if reason else out


async def _post(
    db: AsyncSession, user: Users, o: Orders, method: str, amount: Decimal, reason: str,
    at=None, key: Optional[str] = None, external_id: Optional[str] = None,
) -> OrderPayments:
    p = OrderPayments(
        id=uuid.uuid4(), key=key, number=f"НР-{await next_number(db, 'НР'):05d}", order_id=o.id, company_id=o.company_id,
        method=method, amount=amount, at=at or utcnow(), external_id=external_id, posting=_posting(user, reason),
    )
    db.add(p)
    o.payment_method = method
    why = f" · {reason}" if reason else ""
    log(db, o, user, "payment", f"Оплату проведено вручну · {p.number} · {METHOD[method]} · {money_text(amount)}{why}")
    await db.flush()
    return p


async def _exact_ready(db: AsyncSession, user: Users, o: Orders) -> None:
    """The queue may have grown since the price was named: the promised time if the workshop still can, else the nearest."""
    at, _ = await ready_by_schedule(db, o)
    if not at:
        return
    was = o.finish_at and aware(o.finish_at)
    if was != at:
        old, new = moment_text(o.finish_at, o.deadline_has_time), moment_text(at)
        if old != new:
            log(db, o, user, "status", "Дедлайн за графіком після оплати", old=old, new=new)
    o.finish_at, o.deadline_has_time = at, True


async def start_paid(db: AsyncSession, user: Users, o: Orders) -> None:
    """A paid order goes into work by itself, once a manager has accepted it. Now it has the exact ready time."""
    if o.payment_status == "paid" and o.status == "paid" and o.manager_id:
        await _exact_ready(db, user, o)
        o.status, o.auto_started = "execution", True
        log(db, o, user, "status", "Оплачено, взято в роботу автоматично", **{"from": "paid", "to": "execution"})


async def follow_money(db: AsyncSession, user: Users, o: Orders) -> None:
    """The payment state and the stage follow from the money."""
    before = o.status
    if await received(db, o.id) >= cents(o.total):
        o.payment_status = "paid"
        if stage(o.status) < stage("paid") and o.status not in DEAD:
            o.status = "paid"
    else:
        o.payment_status = "pending"
        # a canceled payment takes back only what went into work by itself: what a person has started goes on
        if o.status == "paid" or (o.status == "execution" and o.auto_started):
            o.status, o.auto_started = "pending", False
    if before != o.status:
        log(db, o, user, "status", "Стан змінено", **{"from": before, "to": o.status})
    await start_paid(db, user, o)


async def pay_rest(db: AsyncSession, user: Users, o: Orders) -> None:
    """«Оплачено» chosen as a stage: the rest of the sum becomes a payment, so money is never without a document."""
    if o.payment_status == "paid":
        return
    due = cents(o.total) - await received(db, o.id)
    if due > 0:
        company = await db.get(OwnCompanies, o.company_id)
        method = o.payment_method or "cash"
        await _post(db, user, o, method if takes(company, method) else "bank", due, "Стан «Оплачено» вибрано вручну")
    o.payment_status = "paid"


async def add_payment(db: AsyncSession, user: Users, o: Orders, b: PaymentInput) -> None:
    amount = cents(b.amount)
    if b.key:
        same = (await db.execute(select(OrderPayments).where(OrderPayments.key == b.key))).scalar_one_or_none()
        if same and same.order_id == o.id:
            return
        if same:
            raise conflict("Оновіть сторінку й проведіть оплату ще раз")
    if o.status in DEAD:
        raise conflict("Замовлення скасовано")
    if amount <= 0:
        raise bad("Вкажіть суму")
    # the clock of a computer may be a little ahead
    if b.at and b.at > utcnow() + timedelta(minutes=5):
        raise bad("Дата оплати ще не настала")
    if b.method in ("liqpay", "monopay"):
        if not b.external_id:
            raise bad("Вкажіть номер транзакції")
        same = await db.execute(
            select(OrderPayments.number, Orders.number)
            .join(Orders, Orders.id == OrderPayments.order_id)
            .where(OrderPayments.method == b.method, OrderPayments.external_id == b.external_id, OrderPayments.canceled.is_(None))
        )
        if found := same.first():
            raise conflict(f"Транзакцію {b.external_id} вже проведено: {found[0]}, {found[1]}")
    due = cents(o.total) - await received(db, o.id)
    if due <= 0:
        raise conflict("Замовлення вже оплачено")
    if amount > due:
        raise bad(f"До сплати лишилось {money_text(due)}")
    company = await db.get(OwnCompanies, o.company_id)
    if not takes(company, b.method):
        raise conflict(f"{short_name(company)} приймає лише оплату на рахунок")
    if amount < due:
        raise bad(f"Без договору лише повна оплата: {money_text(due)}")
    await _post(db, user, o, b.method, amount, b.reason, b.at, b.key, b.external_id or None)
    await follow_money(db, user, o)
    try:
        await db.commit()
    except IntegrityError:
        # the same form twice at the same moment: the first one has made the payment
        await db.rollback()
        raise conflict("Оплату вже проведено. Оновіть сторінку")


async def cancel_payment(db: AsyncSession, user: Users, o: Orders, p: OrderPayments, reason: str) -> None:
    if p.canceled:
        raise conflict("Оплату вже скасовано")
    if not reason:
        raise bad("Вкажіть причину")
    p.canceled = _posting(user, reason)
    log(db, o, user, "payment", f"Скасовано {p.number} · {money_text(p.amount)} · {reason}")
    await db.flush()
    await follow_money(db, user, o)
    await db.commit()
