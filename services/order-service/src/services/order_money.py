"""Money of an order. The system and a person post it through the same functions, so nothing is paid or returned twice.

The same rules as admin-v2 mocks/moneyStore.ts: a payment is never made twice, never deleted, and the state of the
order follows from the money. Receipts are issued in receipts.py.
"""
import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Iterable, Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.baf import BafRefunds
from src.models.merged import SuperOrderPayments
from src.models.money import MoneyConnections, PaymentRefunds, Receipts
from src.models.order import OrderPayments, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.order import BafMoney, OrderMoney, Payment, PaymentInput, Receipt, Refund
from src.services import bell, modules, queue, terms
from src.services.access import aware, full_name, utcnow
from src.services.order_base import METHOD, cents, log, moment_text, money_text, next_number, own_companies, short_name, takes
from src.services.order_states import DEAD, stage
from src.services.production import ready_by_schedule
from src.services.staff import KYIV, bad, conflict

ZERO = Decimal(0)


def needs_receipt(method: str) -> bool:
    """A transfer to the account needs none."""
    return method != "bank"


async def payments_of(db: AsyncSession, order_id: uuid.UUID) -> list[OrderPayments]:
    q = select(OrderPayments).where(OrderPayments.order_id == order_id).order_by(OrderPayments.at, OrderPayments.number)
    return list((await db.execute(q)).scalars())


def baf_method(o: Orders) -> str:
    """How the client had paid in BAF: the money goes back this way."""
    return (o.baf or {}).get("method") or o.payment_method or "cash"


async def baf_refunds(db: AsyncSession, order_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, list[BafRefunds]]:
    out: dict[uuid.UUID, list[BafRefunds]] = {}
    q = select(BafRefunds).where(BafRefunds.order_id.in_(list(order_ids))).order_by(BafRefunds.at, BafRefunds.number)
    for r in (await db.execute(q)).scalars():
        out.setdefault(r.order_id, []).append(r)
    return out


async def received(db: AsyncSession, order_id: uuid.UUID) -> Decimal:
    """Payments of the program and what the client had paid in BAF before."""
    q = select(func.coalesce(func.sum(OrderPayments.amount), 0))
    got = cents((await db.execute(q.where(OrderPayments.order_id == order_id, OrderPayments.canceled.is_(None)))).scalar_one())
    carried = (await db.execute(select(Orders.baf_paid).where(Orders.id == order_id))).scalar_one_or_none()
    return got + cents(carried or 0)


async def refunded(db: AsyncSession, order_id: uuid.UUID) -> Decimal:
    q = select(func.coalesce(func.sum(PaymentRefunds.amount), 0)).join(OrderPayments, OrderPayments.id == PaymentRefunds.payment_id)
    back = cents((await db.execute(q.where(OrderPayments.order_id == order_id, OrderPayments.canceled.is_(None)))).scalar_one())
    q = select(func.coalesce(func.sum(BafRefunds.amount), 0)).where(BafRefunds.order_id == order_id)
    return back + cents((await db.execute(q)).scalar_one())


async def income_of(db: AsyncSession, companies: list[OwnCompanies], year: int) -> dict[uuid.UUID, Decimal]:
    """Money received in the year without what was returned in it: the limit of the tax group is counted from it.

    `otherIncome` — what the system does not know.
    """
    start, end = datetime(year, 1, 1, tzinfo=KYIV), datetime(year + 1, 1, 1, tzinfo=KYIV)
    live = OrderPayments.canceled.is_(None)
    q = select(OrderPayments.company_id, func.sum(OrderPayments.amount)).group_by(OrderPayments.company_id)
    got = dict((await db.execute(q.where(live, OrderPayments.at >= start, OrderPayments.at < end))).tuples().all())
    q = select(OrderPayments.company_id, func.sum(PaymentRefunds.amount)).group_by(OrderPayments.company_id)
    q = q.join(PaymentRefunds, PaymentRefunds.payment_id == OrderPayments.id)
    back = dict((await db.execute(q.where(live, PaymentRefunds.at >= start, PaymentRefunds.at < end))).tuples().all())
    # money paid in BAF was counted there; given back here, it leaves the income of the year
    q = select(BafRefunds.company_id, func.sum(BafRefunds.amount)).where(BafRefunds.at >= start, BafRefunds.at < end)
    old = dict((await db.execute(q.group_by(BafRefunds.company_id))).tuples().all())
    other = {c.id: c.other_income["amount"] if c.other_income["year"] == year else 0 for c in companies}
    return {c.id: cents(got.get(c.id, 0)) - cents(back.get(c.id, 0)) - cents(old.get(c.id, 0)) + cents(other[c.id]) for c in companies}


def payment_out(p: OrderPayments, refunds: Iterable[PaymentRefunds] = ()) -> Payment:
    keys = ("id", "number", "order_id", "company_id", "method", "amount", "external_id", "posting", "canceled", "operation_id")
    back = [Refund(id=r.id, number=r.number, amount=r.amount, posting=r.posting) for r in refunds]
    return Payment(**{k: getattr(p, k) for k in keys}, at=aware(p.at), confirmed_at=p.confirmed_at and aware(p.confirmed_at), refunds=back)


def receipt_values(r: Receipts) -> dict[str, Any]:
    keys = (
        "id", "tag", "number", "kind", "state", "company_id", "branch_id", "shift_id", "order_id", "method", "amount", "posting",
        "outside", "error", "attempts", "source_id", "returned", "comment", "baf",
    )
    return {**{k: getattr(r, k) for k in keys}, "at": aware(r.at), "sent_at": r.sent_at and aware(r.sent_at)}


async def refunds_of(db: AsyncSession, payment_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, list[PaymentRefunds]]:
    out: dict[uuid.UUID, list[PaymentRefunds]] = {}
    q = select(PaymentRefunds).where(PaymentRefunds.payment_id.in_(list(payment_ids))).order_by(PaymentRefunds.at, PaymentRefunds.number)
    for r in (await db.execute(q)).scalars():
        out.setdefault(r.payment_id, []).append(r)
    return out


async def ways_on(db: AsyncSession) -> set[str]:
    """Ways of payment whose modules are on; cash and a transfer need none."""
    connected = set((await db.execute(select(MoneyConnections.service).distinct())).scalars())
    needs = {"card": "terminal", "liqpay": "liqpay", "monopay": "monopay"}
    return {m for m in METHOD if m not in needs or ((m == "card" or m in connected) and await modules.switched_on(db, needs[m]))}


async def money_many(db: AsyncSession, orders: list[Orders]) -> list[OrderMoney]:
    ids = [o.id for o in orders]
    companies = {c.id: c for c in await own_companies(db)}
    on = await ways_on(db)
    payments: dict[uuid.UUID, list[OrderPayments]] = {i: [] for i in ids}
    q = select(OrderPayments).where(OrderPayments.order_id.in_(ids)).order_by(OrderPayments.at, OrderPayments.number)
    for p in (await db.execute(q)).scalars():
        payments[p.order_id].append(p)
    receipts: dict[uuid.UUID, list[Receipts]] = {i: [] for i in ids}
    for r in (await db.execute(select(Receipts).where(Receipts.order_id.in_(ids)).order_by(Receipts.at, Receipts.created_at))).scalars():
        receipts[r.order_id].append(r)
    refunds = await refunds_of(db, [p.id for ps in payments.values() for p in ps])
    under = await terms.valid(db, {terms.buyer_of(o) for o in orders})
    given = await baf_refunds(db, ids)
    out = []
    for o in orders:
        company = companies[o.company_id]
        live = [p for p in payments[o.id] if not p.canceled]
        back = {p.id: sum((cents(r.amount) for r in refunds.get(p.id, [])), ZERO) for p in live}
        carried = cents(o.baf_paid or 0)
        carried_back = sum((cents(r.amount) for r in given.get(o.id, [])), ZERO)
        got = sum((cents(p.amount) for p in live), carried)
        need = sum((cents(p.amount) - back[p.id] for p in live if needs_receipt(p.method)), ZERO)
        done = sum(((-1 if r.kind == "return" else 1) * cents(r.amount) for r in receipts[o.id] if r.state == "done" and not r.baf), ZERO)
        out.append(
            OrderMoney(
                order_id=o.id,
                number=o.number,
                client=o.payer_name or o.contact_name,
                company_id=o.company_id,
                company_name=short_name(company),
                method=o.payment_method,
                ways=[m for m in METHOD if takes(company, m) and m in on],
                on_contract=terms.on_contract(under.get(terms.buyer_of(o))),
                total=o.total,
                received=got,
                refunded=sum(back.values(), carried_back),
                due=max(ZERO, cents(o.total) - got),
                fiscalized=done,
                missing=max(ZERO, need - done),
                payments=[payment_out(p, refunds.get(p.id, [])) for p in payments[o.id]],
                receipts=[Receipt(**receipt_values(r)) for r in receipts[o.id]],
                baf=BafMoney(number=o.baf["number"], paid=carried, refunded=carried_back, method=baf_method(o)) if carried else None,
            )
        )
    return out


async def money_of(db: AsyncSession, o: Orders) -> OrderMoney:
    return (await money_many(db, [o]))[0]


def posting_of(user: Users, reason: str = "") -> dict:
    """The system has no id: what it posts is not posted by hand."""
    out = {"author": full_name(user), "manual": user.id is not None, "at": utcnow().isoformat()}
    return {**out, "reason": reason} if reason else out


async def _post(
    db: AsyncSession, user: Users, o: Orders, method: str, amount: Decimal, reason: str,
    at=None, key: Optional[str] = None, external_id: Optional[str] = None, operation_id: Optional[uuid.UUID] = None,
) -> OrderPayments:
    p = OrderPayments(
        id=uuid.uuid4(), key=key, number=f"НР-{await next_number(db, 'НР'):05d}", order_id=o.id, company_id=o.company_id,
        method=method, amount=amount, at=at or utcnow(), external_id=external_id, posting=posting_of(user, reason),
        operation_id=operation_id,
    )
    db.add(p)
    o.payment_method = method
    why = f" · {reason}" if reason else ""
    done = "Оплату проведено вручну" if user.id else "Оплату зараховано"
    log(db, o, user, "payment", f"{done} · {p.number} · {METHOD[method]} · {money_text(amount)}{why}")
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
        await bell.moved(db, user, o, "paid")
        await queue.message(db, user, o, "paid")
        log(db, o, user, "status", "Оплачено, взято в роботу автоматично", **{"from": "paid", "to": "execution"})


async def follow_money(db: AsyncSession, user: Users, o: Orders) -> None:
    """The payment state and the stage follow from the money."""
    before = o.status
    got = await received(db, o.id)
    if 0 < got <= await refunded(db, o.id):
        o.payment_status = "refunded"
    elif got >= cents(o.total):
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
    if o.payment_status in ("paid", "refunded"):
        return
    due = cents(o.total) - await received(db, o.id)
    if due > 0:
        company = await db.get(OwnCompanies, o.company_id)
        method = o.payment_method or "cash"
        await _post(db, user, o, method if takes(company, method) else "bank", due, "Стан «Оплачено» вибрано вручну")
    o.payment_status = "paid"


async def add_payment(db: AsyncSession, user: Users, o: Orders, b: PaymentInput) -> None:
    """Commits: the payment stays even if the cash register is down."""
    amount = cents(b.amount)
    if b.key:
        same = (await db.execute(select(OrderPayments).where(OrderPayments.key == b.key))).scalar_one_or_none()
        if same and same.order_id == o.id:
            return
        if same:
            raise conflict("Оновіть сторінку й проведіть оплату ще раз")
    if o.super_order:
        raise conflict(f"Замовлення оплачується через {o.super_order}")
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
    if b.method not in await ways_on(db):
        raise conflict(f"{METHOD[b.method]}: модуль вимкнено")
    if amount < due and not terms.on_contract(await terms.valid_of(db, terms.buyer_of(o))):
        raise bad(f"Без договору лише повна оплата: {money_text(due)}")
    await _post(db, user, o, b.method, amount, b.reason, b.at, b.key, b.external_id or None)
    await follow_money(db, user, o)
    try:
        await db.commit()
    except IntegrityError:
        # the same form twice at the same moment: the first one has made the payment
        await db.rollback()
        raise conflict("Оплату вже проведено. Оновіть сторінку")


async def credit(
    db: AsyncSession, user: Users, o: Orders, method: str, amount: Decimal, at: datetime, external_id: Optional[str],
    operation_id: Optional[uuid.UUID] = None, company_id: Optional[uuid.UUID] = None,
) -> OrderPayments:
    """Money that has come is a fact: it may be short or late. `o` is locked. Without commit."""
    p = await _post(db, user, o, method, amount, "", at, None, external_id, operation_id)
    # the income is counted for the company whose account it is
    p.company_id = company_id or o.company_id
    await follow_money(db, user, o)
    return p


async def credit_part(
    db: AsyncSession, user: Users, o: Orders, whole: SuperOrderPayments, part: int, amount: Decimal, external_id: Optional[str] = None
) -> None:
    """The share of an order in a payment of its super-order. `o` is locked. Without commit."""
    db.add(OrderPayments(
        id=uuid.uuid4(), number=f"{whole.number}/{part}", order_id=o.id, company_id=whole.company_id, method=whole.method, amount=amount,
        at=whole.at, external_id=external_id, posting=whole.posting, operation_id=whole.operation_id, super_payment_id=whole.id,
    ))
    o.payment_method = whole.method
    await db.flush()
    paid = await received(db, o.id) >= cents(o.total)
    what = "Оплачено через зведене" if paid else "Частину оплачено через зведене"
    log(db, o, user, "payment", f"{what} {whole.super_order} · {whole.number} · {money_text(amount)}")
    await follow_money(db, user, o)


async def typed_transfer(db: AsyncSession, order_id: uuid.UUID, amount: Decimal) -> Optional[OrderPayments]:
    """A transfer entered in the order by hand before the statement had it: the operation proves it instead of paying again."""
    q = select(OrderPayments).where(
        OrderPayments.order_id == order_id, OrderPayments.canceled.is_(None), OrderPayments.method == "bank",
        OrderPayments.operation_id.is_(None), OrderPayments.amount == amount, OrderPayments.super_payment_id.is_(None),
    )
    found = (await db.execute(q.order_by(OrderPayments.at).execution_options(populate_existing=True))).scalars()
    return next((p for p in found if p.posting["manual"]), None)


async def cancel_payment(
    db: AsyncSession, user: Users, o: Orders, p: OrderPayments, reason: str, from_bank: bool = False, whole: bool = False
) -> None:
    """`whole` — together with the other parts of a payment of the super-order. Without commit."""
    if p.super_payment_id and not whole:
        number = p.number.partition("/")[0]
        raise conflict(f"{number} оплачує кілька замовлень: скасуйте його у зведеному{f' {o.super_order}' if o.super_order else ''}")
    if p.canceled:
        raise conflict("Оплату вже скасовано")
    if not reason:
        raise bad("Вкажіть причину")
    if not from_bank and p.operation_id:
        raise conflict("Оплата є у виписці: скасуйте рознесення в «Банку»")
    if not from_bank and (not p.posting["manual"] or p.confirmed_at):
        raise conflict("Оплату підтвердив сервіс: оформіть повернення")
    if p.id in await refunds_of(db, [p.id]):
        raise conflict("За цією оплатою вже є повернення")
    if needs_receipt(p.method):
        # first the locks: a receipt that is being issued now is seen as it ends
        waiting = select(Receipts).where(Receipts.order_id == o.id, Receipts.kind == "sale", Receipts.state == "error")
        failed = list((await db.execute(waiting.with_for_update().execution_options(populate_existing=True))).scalars())
        m = await money_of(db, o)
        # a receipt without the money behind it is a mistake in the tax office
        if m.fiscalized > 0 and cents(m.missing) < cents(p.amount):
            raise conflict("На цю оплату є чек: спершу проведіть чек повернення")
        if any(r.uncertain for r in failed):
            raise conflict("Каса ще не відповіла, чи видано чек: спершу повторіть його в «Помилках»")
        for r in failed:
            # an unissued receipt of this payment is not needed any more
            await db.delete(r)
    p.canceled = posting_of(user, reason)
    log(db, o, user, "payment", f"Скасовано {p.number} · {money_text(p.amount)} · {reason}")
    await db.flush()
    await follow_money(db, user, o)
