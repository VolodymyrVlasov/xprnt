"""Online payment of orders: links, the money that has come by them, the money given back.

A notification only says that it is time to ask: the truth is the answer of the service to a request with our key. The
links are asked about by the worker too, so a payment is found even when no notification can reach this server.
"""
import logging
import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, Optional

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.models.acquiring import GatewayRefunds, PaymentLinks
from src.models.money import MoneyConnections
from src.models.order import OrderPayments, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.money import SaleInput
from src.services import gateways, modules, receipts
from src.services.access import SYSTEM, aware, full_name, utcnow
from src.services.order_base import cents, log, money_text, short_name, takes
from src.services.order_money import credit, payments_of, received
from src.services.order_states import DEAD
from src.services.staff import conflict, missing

logger = logging.getLogger(__name__)
SERVICES = ("liqpay", "monopay")
LIFE = timedelta(days=3)
# money on its way is waited for
LATE = timedelta(days=4)


async def _connection(db: AsyncSession, company_id: uuid.UUID, service: str) -> Optional[MoneyConnections]:
    return await db.get(MoneyConnections, (company_id, service, ""))


async def _key(db: AsyncSession, company_id: uuid.UUID, service: str) -> tuple[MoneyConnections, str]:
    c = await _connection(db, company_id, service)
    if not c:
        raise conflict(f"{gateways.NAME[service]} компанії не підключено")
    key = await modules.secret_of(db, service, str(company_id))
    if not key:
        raise conflict(f"{gateways.NAME[service]}: {modules.UNREADABLE}")
    return c, key


async def lock_order(db: AsyncSession, order_id: uuid.UUID) -> Orders:
    q = select(Orders).where(Orders.id == order_id).with_for_update(key_share=True).execution_options(populate_existing=True)
    return (await db.execute(q)).scalar_one()


# ---------------------------------------------------------------- links

async def live_link(db: AsyncSession, o: Orders, service: str, amount: Decimal, left: timedelta = timedelta(0)) -> Optional[PaymentLinks]:
    q = select(PaymentLinks).where(
        PaymentLinks.order_id == o.id, PaymentLinks.service == service, PaymentLinks.company_id == o.company_id, PaymentLinks.state == "open",
        PaymentLinks.amount == amount, PaymentLinks.expires_at > utcnow() + left,
    )
    return (await db.execute(q.order_by(PaymentLinks.created_at.desc()).limit(1))).scalar_one_or_none()


async def pay_link(db: AsyncSession, who: Users, o: Orders, service: str) -> dict[str, Any]:
    """The address for the client. `o` is locked; the same link is given again while it lives."""
    name = gateways.NAME[service]
    if o.super_order:
        raise conflict(f"Замовлення оплачується через {o.super_order}")
    if o.status in DEAD:
        raise conflict("Замовлення скасовано")
    due = cents(o.total) - await received(db, o.id)
    if due <= 0:
        raise conflict("Замовлення вже оплачено")
    company = await db.get(OwnCompanies, o.company_id)
    if not takes(company, service):
        raise conflict(f"{short_name(company)} приймає лише оплату на рахунок")
    if not await modules.switched_on(db, service):
        raise conflict(f"{name}: модуль вимкнено")
    x = await live_link(db, o, service, due, timedelta(hours=12))
    if not x:
        c, key = await _key(db, o.company_id, service)
        link_id, until = uuid.uuid4(), utcnow() + LIFE
        base = settings.PUBLIC_API_URL.rstrip("/")
        notify = f"{base}/api/v1/payments/notify/{service}" if base else ""
        try:
            invoice, url = await gateways.make_link(service, c.name, key, str(link_id), o.number, due, until, notify, "")
        except gateways.GatewayError as e:
            _heard(c, e)
            await db.commit()
            raise conflict(f"Посилання не створено. {e.text}")
        x = PaymentLinks(
            id=link_id, order_id=o.id, company_id=o.company_id, service=service, external_id=invoice, url=url, amount=due, state="open",
            expires_at=until, next_at=utcnow() + timedelta(minutes=1), details={},
        )
        db.add(x)
        log(db, o, who, "payment", f"Створено посилання на оплату · {name} · {money_text(due)}")
        await db.commit()
    return {"url": x.url, "method": service, "amount": float(x.amount), "until": aware(x.expires_at).isoformat()}


def _heard(c: MoneyConnections, problem: Optional[gateways.GatewayError]) -> None:
    """Only what is wrong with the connection itself; a slow answer passes by itself."""
    if not problem:
        c.error = None
    elif problem.wrong_key:
        c.error = problem.error


def _next(x: PaymentLinks, now: datetime) -> datetime:
    age = now - aware(x.created_at)
    return now + timedelta(minutes=1 if age < timedelta(minutes=30) else 10 if age < timedelta(days=1) else 60)


async def ask(db: AsyncSession, link_id: uuid.UUID) -> Optional[OrderPayments]:
    """Asks the service about one link and writes down the payment. Commits; raises GatewayError. Nothing is locked while it answers."""
    x = await db.get(PaymentLinks, link_id, populate_existing=True)
    c, key = await _key(db, x.company_id, x.service)
    x.next_at = _next(x, utcnow())
    await db.commit()
    try:
        s = await gateways.status(x.service, c.name, key, str(x.id), x.external_id, c.test)
    except gateways.GatewayError as e:
        _heard(c, e)
        await db.commit()
        raise
    _heard(c, None)
    o = await lock_order(db, x.order_id)
    await db.refresh(x)
    if x.state != "open":
        await db.commit()
        return await db.get(OrderPayments, x.payment_id) if x.payment_id else None
    if s.state not in ("paid", "reversed"):
        gone = utcnow() - aware(x.expires_at)
        if s.state == "closed" or (gone > timedelta(hours=1) and s.state != "waits") or gone > LATE:
            x.state, x.next_at = "closed", None
        await db.commit()
        return None
    p, new = await _paid(db, o, x, s)
    x.state, x.next_at, x.payment_id, x.details = "paid", None, p.id, s.details
    await db.commit()
    if new and s.state == "paid":
        await _receipt(db, o.id, p)
    return p


async def _paid(db: AsyncSession, o: Orders, x: PaymentLinks, s: gateways.Status) -> tuple[OrderPayments, bool]:
    """It may come late, after a person has posted the same payment: then that one is confirmed, not repeated."""
    live = [p for p in await payments_of(db, o.id) if not p.canceled and p.method == x.service]
    known = next((p for p in live if p.external_id == s.external_id), None)
    known = known or next((p for p in live if p.posting["manual"] and not p.confirmed_at and cents(p.amount) == s.amount), None)
    if known:
        known.external_id, known.confirmed_at = s.external_id, known.confirmed_at or utcnow()
        return known, False
    due = cents(o.total) - await received(db, o.id)
    # money that has come is a fact, even when the order is paid already or canceled
    p = await credit(db, SYSTEM, o, x.service, s.amount, s.at, s.external_id, None, x.company_id)
    if s.amount > due or o.status in DEAD:
        why = "замовлення скасовано" if o.status in DEAD else f"понад борг {money_text(s.amount - max(due, Decimal(0)))}"
        log(db, o, SYSTEM, "payment", f"{p.number}: {why}, гроші треба повернути")
    return p, True


async def _receipt(db: AsyncSession, order_id: uuid.UUID, p: OrderPayments) -> None:
    """The payment stays whatever happens here: it is seen in «Фіскалізувати чек»."""
    rules = await receipts.rules_of(db)
    if not (rules.receipt_after_liqpay if p.method == "liqpay" else rules.receipt_after_monopay) or not await modules.is_on(db, "kasa"):
        return
    try:
        o = await lock_order(db, order_id)
        await receipts.issue_sale(db, SYSTEM, o, SaleInput(order_id=str(order_id), method=p.method, amount=float(p.amount)))
    except HTTPException:
        await db.rollback()


async def check_order(db: AsyncSession, order_id: uuid.UUID, service: Optional[str] = None) -> Optional[OrderPayments]:
    """«Перевірити»: the payment that has been found now, or None. A service that is silent is an error for the person."""
    q = select(PaymentLinks.id).where(PaymentLinks.order_id == order_id, PaymentLinks.state == "open").order_by(PaymentLinks.created_at.desc())
    found = None
    for i in (await db.execute(q.where(PaymentLinks.service == service) if service else q)).scalars().all():
        try:
            found = await ask(db, i) or found
        except gateways.GatewayError as e:
            raise conflict(e.text)
    return found


async def noticed(db: AsyncSession, service: str, link_id: Optional[str] = None, invoice: Optional[str] = None) -> None:
    """A notification: anybody can send one, so it only brings the next question closer."""
    q = select(PaymentLinks).where(PaymentLinks.service == service, PaymentLinks.state == "open")
    try:
        q = q.where(PaymentLinks.id == uuid.UUID(link_id)) if link_id else q.where(PaymentLinks.external_id == str(invoice))
    except ValueError:
        return
    x = (await db.execute(q)).scalar_one_or_none()
    if not x:
        return
    try:
        await ask(db, x.id)
    except (gateways.GatewayError, HTTPException):
        # the worker asks again
        await db.rollback()


async def liqpay_key(db: AsyncSession, link_id: str) -> Optional[str]:
    try:
        x = await db.get(PaymentLinks, uuid.UUID(link_id))
    except ValueError:
        return None
    return await modules.secret_of(db, "liqpay", str(x.company_id)) if x else None


async def follow_links(db: AsyncSession) -> None:
    """The step of the worker."""
    q = select(PaymentLinks.id).where(PaymentLinks.state == "open", PaymentLinks.next_at <= utcnow()).order_by(PaymentLinks.next_at).limit(50)
    for i in (await db.execute(q)).scalars().all():
        try:
            await ask(db, i)
        except (gateways.GatewayError, HTTPException) as e:
            await db.rollback()
            logger.warning("A payment link is not checked: %s", type(e).__name__)


async def busy(db: AsyncSession, company_id: uuid.UUID, service: str) -> Optional[str]:
    """Why the key cannot be taken away or changed for the key of another seller."""
    q = select(PaymentLinks.expires_at).where(PaymentLinks.company_id == company_id, PaymentLinks.service == service, PaymentLinks.state == "open")
    last = (await db.execute(q.order_by(PaymentLinks.expires_at.desc()).limit(1))).scalar_one_or_none()
    if not last:
        return None
    return "Клієнти ще мають посилання на оплату. Вимкніть модуль, а ключ заберіть, коли їх строк мине (3 дні)"


# ---------------------------------------------------------------- money given back

async def give_back(db: AsyncSession, who: Users, o: Orders, form: dict, needs: dict[uuid.UUID, Decimal]) -> bool:
    """Asks the services for the refunds of one return: payment → amount. True — all the money has gone back, and the
    caller writes the return down in the same transaction. False — it was asked for now (committed, `o` is not locked
    any more): the caller starts again.

    A request without an answer is never repeated: monopay is asked for the state of the refund. LiqPay does not tell about a
    part of a payment, so a person looks into its cabinet and confirms by returning once more.
    """
    q = select(PaymentLinks).where(PaymentLinks.payment_id.in_(list(needs)), PaymentLinks.state == "paid")
    links = {x.id: (x, needs[x.payment_id]) for x in (await db.execute(q)).scalars()}
    if not links:
        return True
    q = select(GatewayRefunds).where(GatewayRefunds.link_id.in_(list(links)), GatewayRefunds.recorded.is_(False), GatewayRefunds.state != "failed")
    open_ = {r.link_id: r for r in (await db.execute(q.with_for_update().execution_options(populate_existing=True))).scalars()}
    for link_id, r in open_.items():
        if cents(r.amount) != links[link_id][1]:
            raise conflict(f"Спершу завершіть повернення на {money_text(r.amount)}: виберіть ті самі вироби")
    todo = [i for i in links if i not in open_ or open_[i].state == "asked"]
    if not todo:
        for r in open_.values():
            r.recorded = True
        return True
    link, amount = links[todo[0]]
    r = open_.get(link.id)
    name = gateways.NAME[link.service]
    c, key = await _key(db, link.company_id, link.service)
    if not r:
        r = GatewayRefunds(
            id=uuid.uuid4(), link_id=link.id, order_id=o.id, amount=amount, state="asked", form=form, author=full_name(who), created_at=utcnow()
        )
        db.add(r)
        await db.commit()
        try:
            r.state = await gateways.refund(link.service, c.name, key, str(link.id), link.external_id, str(r.id), amount)
        except gateways.GatewayError as e:
            _heard(c, e)
            if e.sure:
                r.state = "failed"
            await db.commit()
            raise conflict(f"Гроші не повернуто. {e.text}" if e.sure else _unsure(name))
        await db.commit()
        if r.state == "asked":
            raise conflict(f"{name} ще повертає гроші. Повернення проведеться саме")
        return False
    if utcnow() - aware(r.created_at) < timedelta(seconds=40):
        raise conflict("Повернення вже виконується")
    await db.commit()
    try:
        s = await gateways.status(link.service, c.name, key, str(link.id), link.external_id, c.test)
    except gateways.GatewayError as e:
        raise conflict(e.text)
    if link.service == "monopay":
        told = s.refunds.get(str(r.id))
        r.state = {"success": "done", "processing": "asked"}.get(told or "", "failed")
    elif s.state == "reversed":
        r.state = "done"
    elif who.id and utcnow() - aware(r.created_at) > timedelta(minutes=10):
        r.state = "done"
        log(db, o, who, "payment", f"Повернення {money_text(amount)} у LiqPay підтверджено вручну")
    await db.commit()
    if r.state == "asked":
        raise conflict(_unsure(name) if link.service == "liqpay" else f"{name} ще повертає гроші. Повернення проведеться саме")
    if r.state == "failed":
        raise conflict(f"{name} не повернув гроші. Проведіть повернення ще раз")
    return False


def _unsure(name: str) -> str:
    if name == "LiqPay":
        return "LiqPay не відповів, чи повернуто гроші. Перевірте в кабінеті LiqPay і через 10 хвилин проведіть те саме повернення ще раз: гроші вдруге не підуть"
    return f"{name} не відповів. Повернення проведеться саме, коли сервіс відповість"


async def finish_refunds(db: AsyncSession) -> None:
    """The step of the worker: a return whose money went back late is written down with the form it was asked by."""
    from src.schemas.money import ReturnInput
    from src.services import returns

    now = utcnow()
    q = select(GatewayRefunds, PaymentLinks.service).join(PaymentLinks, PaymentLinks.id == GatewayRefunds.link_id).where(
        GatewayRefunds.recorded.is_(False), GatewayRefunds.state != "failed", GatewayRefunds.created_at < now - timedelta(minutes=1),
        GatewayRefunds.created_at > now - LATE,
    )
    jobs = {}
    for r, service in (await db.execute(q)).tuples():
        # LiqPay either tells at once or a person has to look
        if r.state == "done" or service == "monopay" or aware(r.created_at) > now - timedelta(minutes=10):
            jobs[r.order_id] = r.form, r.author
    for order_id, (form, author) in jobs.items():
        try:
            who = SimpleNamespace(**{**vars(SYSTEM), "name": author})
            await returns.return_order(db, who, await lock_order(db, order_id), ReturnInput(**form))
        except HTTPException:
            await db.rollback()


def method_of(value: str) -> str:
    if value not in SERVICES:
        raise missing("Сервіс не знайдено")
    return value

