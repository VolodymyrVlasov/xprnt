"""«Каса»: receipts, shifts and the cash drawer. The register itself is Вчасно.Каса (kasa.py).

No receipt is ever issued twice: its row with a unique tag is saved before the request, and what has not been answered
is only repeated with the same tag.
"""
import re
import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Optional

import httpx
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.acquiring import PaymentLinks
from src.models.client import Contacts
from src.models.money import CashShifts, MoneyConnections, Receipts
from src.models.order import OrderPayments, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.money import CashInput, MoneyRules, OutsideInput, SaleInput
from src.schemas.order import OrderMoney
from src.services import kasa, modules, panel
from src.services.access import SYSTEM, aware, full_name, utcnow
from src.services.order_base import cents, log, money_text, split_sum
from src.services.order_docs import goods_name
from src.services.order_money import money_of, needs_receipt, posting_of
from src.services.staff import KYIV, bad, conflict

RETRY_MINUTES = (1, 5, 15, 60)
WAITING = "Чек надсилається на касу"
TASK = {"sale": kasa.SALE, "return": kasa.RETURN, "cashIn": kasa.CASH_IN, "cashOut": kasa.CASH_OUT}


def new_tag() -> str:
    return f"xprnt-{uuid.uuid4()}"


async def rules_of(db: AsyncSession) -> MoneyRules:
    return MoneyRules(**(await panel._saved(db, "money") or {}))


# ---------------------------------------------------------------- the register

async def register_of(db: AsyncSession, company_id: uuid.UUID, branch_id: Any, lock: bool = False) -> Optional[MoneyConnections]:
    q = select(MoneyConnections).where(
        MoneyConnections.company_id == company_id, MoneyConnections.service == "prro", MoneyConnections.branch == str(branch_id)
    )
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(q)).scalar_one_or_none()


async def _key(db: AsyncSession, c: Optional[MoneyConnections]) -> tuple[Optional[str], Optional[dict]]:
    """The key of a register, or why it cannot be used."""
    if not await modules.switched_on(db, "kasa"):
        return None, {"code": None, "text": "Вчасно.Касу вимкнено"}
    if not c:
        return None, {"code": None, "text": "Касу компанії не підключено"}
    key = await modules.secret_of(db, "kasa", f"{c.company_id}:{c.branch}")
    return (key, None) if key else (None, {"code": None, "text": modules.UNREADABLE})


def _down(problem: dict) -> Exception:
    return conflict(f"Каса недоступна: {problem['text']}")


def _heard(c: MoneyConnections, a: kasa.Answer) -> None:
    """What an answer says about the register itself: a rejected receipt is not its fault."""
    c.asked_at = utcnow()
    if a.ok:
        c.error = None
        if a.drawer is not None:
            c.drawer = a.drawer
    elif not a.sure or a.again or a.code in (401, 403, 1019, 1020, 1029, 1062, 2009):
        c.error = a.error


async def drawer_of(db: AsyncSession, company_id: uuid.UUID, branch_id: Any) -> Decimal:
    c = await register_of(db, company_id, branch_id)
    return cents(c.drawer) if c else Decimal(0)


async def need_cash(db: AsyncSession, c: Optional[MoneyConnections], amount: Decimal) -> None:
    """Refuses what the drawer has no money for; the register is asked first, somebody may have used its cabinet."""
    if c and c.drawer >= amount:
        return
    key, _ = await _key(db, c)
    if c and key:
        _heard(c, await kasa.execute(key, kasa.STATUS))
    if not c or c.drawer < amount:
        raise bad(f"У касі лише {money_text(c.drawer if c else 0)}")


# ---------------------------------------------------------------- shifts

async def open_shift(db: AsyncSession, company_id: uuid.UUID, branch_id: Any) -> Optional[CashShifts]:
    q = select(CashShifts).where(CashShifts.company_id == company_id, CashShifts.closed_at.is_(None))
    return (await db.execute(q.where(CashShifts.branch_id == uuid.UUID(str(branch_id))))).scalar_one_or_none()


def _close(s: CashShifts, who: Users, drawer: Decimal, at: datetime) -> None:
    s.closed, s.closed_at, s.drawer = {**posting_of(who), "at": at.isoformat()}, at, drawer


async def _shift_for(db: AsyncSession, c: MoneyConnections, number: Optional[int], at: datetime) -> CashShifts:
    """The register opens and closes shifts itself, its number of the shift is the truth."""
    branch_id = uuid.UUID(c.branch)
    s = await open_shift(db, c.company_id, branch_id)
    if s and number in (None, s.number):
        return s
    if s:
        _close(s, SYSTEM, cents(c.drawer), at)
        await db.flush()
    if number is None:
        last = select(func.max(CashShifts.number)).where(CashShifts.company_id == c.company_id, CashShifts.branch_id == branch_id)
        number = ((await db.execute(last)).scalar_one() or 0) + 1
    s = CashShifts(id=uuid.uuid4(), company_id=c.company_id, branch_id=branch_id, number=number, opened_at=at)
    db.add(s)
    await db.flush()
    return s


async def _z_report(db: AsyncSession, c: MoneyConnections, key: str, s: Optional[CashShifts], who: Users) -> kasa.Answer:
    """Without commit. An answer «there is no open shift» means that it is closed."""
    a = await kasa.execute(key, kasa.Z_REPORT, tag=f"xprnt-z-{s.id}" if s else new_tag())
    _heard(c, a)
    closed = a.ok or a.code == kasa.NO_SHIFT
    if closed and s:
        _close(s, who, cents(c.drawer), a.at if a.ok else utcnow())
    return kasa.Answer(True) if closed else a


async def close_shift(db: AsyncSession, who: Users, company_id: uuid.UUID, branch_id: Any) -> CashShifts:
    c = await register_of(db, company_id, branch_id, lock=True)
    s = await open_shift(db, company_id, branch_id)
    if not s:
        raise conflict("Зміну вже закрито")
    key, problem = await _key(db, c)
    if problem or not c or not key:
        raise _down(problem or {"text": kasa.SILENT})
    a = await _z_report(db, c, key, s, who)
    await db.commit()
    if not a.ok:
        raise _down(a.error)
    return s


# ---------------------------------------------------------------- one receipt

async def _recipient(db: AsyncSession, r: Receipts) -> dict[str, str]:
    """Where the register sends the link: the e-mail of the contact, else the phone."""
    o = await db.get(Orders, r.order_id) if r.order_id else None
    contact = await db.get(Contacts, o.contact_id) if o and o.contact_id else None
    points = {p.kind: p.value for p in reversed(contact.points)} if contact else {}
    if points.get("email"):
        return {"email": points["email"]}
    return {"phone": points["phone"]} if points.get("phone", "").startswith("+380") else {}


async def _card(db: AsyncSession, r: Receipts) -> dict[str, str]:
    """What LiqPay or monopay has told about the card."""
    q = select(PaymentLinks).where(PaymentLinks.order_id == r.order_id, PaymentLinks.service == r.method, PaymentLinks.state == "paid")
    if r.kind == "sale":
        q = q.where(PaymentLinks.amount == r.amount)
    x = (await db.execute(q.order_by(PaymentLinks.created_at.desc()).limit(1))).scalar_one_or_none()
    return dict(x.details) if x else {}


async def _fiscal(db: AsyncSession, r: Receipts) -> dict[str, Any]:
    amount = float(r.amount)
    if r.kind in ("cashIn", "cashOut"):
        return {"cash": {"type": 0, "sum": amount, "comment_down": r.comment}}
    company = await db.get(OwnCompanies, r.company_id)
    tax = kasa.TAX_VAT if company.vat else kasa.TAX_NONE
    rows = [
        {"code": str(n), "name": x["name"], "cnt": x["quantity"], "price": x["price"], "cost": x["sum"], "disc": 0, "taxgrp": tax}
        for n, x in enumerate(r.lines, 1)
    ]
    receipt = {"sum": amount, "rows": rows, "pays": [{"type": kasa.PAY_TYPE[r.method], "sum": amount, **await _card(db, r)}]}
    return {"receipt": {**receipt, "comment_down": r.comment} if r.comment else receipt}


async def send(db: AsyncSession, receipt_id: uuid.UUID, who: Users, again: bool = False) -> Receipts:
    """One request to the register. Commits; the result is in the row: done, or an error with the time of the next try."""
    q = select(Receipts).where(Receipts.id == receipt_id).with_for_update().execution_options(populate_existing=True)
    r = (await db.execute(q)).scalar_one()
    if r.state == "done":
        return r
    c = await register_of(db, r.company_id, r.branch_id, lock=True)
    key, problem = await _key(db, c)
    a = kasa.Answer(False, None, (problem or {"text": kasa.SILENT})["text"])
    recipient: dict[str, str] = {}
    if key and c:
        recipient = await _recipient(db, r) if r.send else {}
        ask = {"userinfo": recipient, **await _fiscal(db, r)}
        a = await kasa.execute(key, TASK[r.kind], tag=r.tag, **ask)
        if a.code == kasa.OLD_SHIFT and (await _z_report(db, c, key, await open_shift(db, c.company_id, c.branch), SYSTEM)).ok:
            # the shift of yesterday was still open
            a = await kasa.execute(key, TASK[r.kind], tag=r.tag, **ask)
        _heard(c, a)
    now = utcnow()
    # a refusal of the register says that the earlier requests with this tag have not passed either; silence says nothing
    sure = a.sure and (a.code not in (None, *kasa.UNHEARD) or not r.attempts or r.attempts[0]["sure"])
    r.attempts = [{"at": now.isoformat(), "author": full_name(who), "ok": a.ok, "sure": sure}, *r.attempts]
    if a.ok and c:
        r.state, r.error, r.uncertain, r.retry_at = "done", None, False, None
        r.number, r.at = a.number, a.at
        r.shift_id = (await _shift_for(db, c, a.shift, a.at)).id
        if recipient:
            r.sent_at = now
        if again:
            r.posting = posting_of(who, "Повтор після помилки")
            r.manual = who.id is not None
    else:
        r.error, r.uncertain = a.error, not sure
        n = len(r.attempts)
        r.retry_at = now + timedelta(minutes=RETRY_MINUTES[n - 1]) if a.again and n <= len(RETRY_MINUTES) else None
    if r.order_id and (a.ok or len(r.attempts) == 1 or who.id):
        await _log(db, r, who)
    await db.commit()
    return r


async def _log(db: AsyncSession, r: Receipts, who: Users) -> None:
    o = await db.get(Orders, r.order_id)
    what = "чек повернення" if r.kind == "return" else "чек"
    if r.state == "error":
        text = f"{what.capitalize()} не фіскалізовано · {(r.error or {}).get('text', '')}"
    else:
        done = "Внесено фіскалізований" if r.outside else "Фіскалізовано вручну" if who.id else "Створено фіскальний"
        text = f"{done} {what} ФН {r.number} · {money_text(r.amount)}"
    log(db, o, who, "documents", text)


def draft(who: Users, reason: str = "", **values: Any) -> Receipts:
    """A row before its request: if the server stops now, it is repeated with the same tag."""
    now = utcnow()
    return Receipts(
        id=uuid.uuid4(), tag=new_tag(), state="error", at=now, posting=posting_of(who, reason), manual=who.id is not None,
        error={"code": None, "text": WAITING}, attempts=[], uncertain=True, retry_at=now + timedelta(minutes=2), **values,
    )


# ---------------------------------------------------------------- receipts of a sale

def receipt_line(name: str, quantity: int, total: Decimal, unit: str = "шт") -> dict[str, Any]:
    """The register multiplies the price by the quantity and wants the sum to a kopeck: what does not meet is one set."""
    name = name[:200]
    price = cents(total / quantity)
    if quantity > 1 and price * quantity != total:
        return {"name": f"{name}, {quantity} {unit}", "quantity": 1, "price": float(total), "sum": float(total)}
    return {"name": name, "quantity": quantity, "price": float(price), "sum": float(total)}


def _lines(o: Orders, amount: Decimal) -> list[dict[str, Any]]:
    if amount != cents(o.total):
        # a part of the sum is one line: a receipt has to match its lines
        return [receipt_line(f"Друкована продукція, замовлення {o.number}", 1, amount)]
    parts = split_sum(amount, [cents(i.price) - cents(i.discount) for i in o.items])
    return [receipt_line(goods_name(i.name, i.params), i.qty, part, i.unit) for i, part in zip(o.items, parts) if part > 0]


async def _by_key(db: AsyncSession, key: Optional[str]) -> Optional[Receipts]:
    return (await db.execute(select(Receipts).where(Receipts.key == key).limit(1))).scalar_one_or_none() if key else None


async def failed_sale(db: AsyncSession, order_id: uuid.UUID) -> Optional[Receipts]:
    q = select(Receipts).where(Receipts.order_id == order_id, Receipts.kind == "sale", Receipts.state == "error").limit(1)
    return (await db.execute(q.with_for_update().execution_options(populate_existing=True))).scalar_one_or_none()


def _refuse_sale(m: OrderMoney, amount: Decimal) -> None:
    missing = cents(m.missing)
    if missing <= 0:
        last = next((r for r in reversed(m.receipts) if r.kind == "sale" and r.state == "done"), None)
        if last:
            raise conflict(f"Чек уже є: ФН {last.number}")
        raise conflict("Переказ на рахунок чека не потребує" if m.received > 0 else "Спершу проведіть оплату")
    if amount <= 0:
        raise bad("Вкажіть суму")
    if amount > missing:
        raise bad(f"Без чека лишилось {money_text(missing)}")


async def issue_sale(db: AsyncSession, who: Users, o: Orders, b: SaleInput) -> Receipts:
    """`o` is locked. A receipt of this order that has failed before is the one repeated: one document per payment."""
    if same := await _by_key(db, b.key):
        return same
    amount = cents(b.amount)
    r = await failed_sale(db, o.id)
    _refuse_sale(await money_of(db, o), amount)
    if not needs_receipt(b.method):
        raise bad("Переказ на рахунок чека не потребує")
    lines = _lines(o, amount)
    if r:
        if (cents(r.amount), r.method, r.lines) != (amount, b.method, lines):
            if r.uncertain:
                raise conflict("Каса ще не відповіла на попередній чек цього замовлення: спершу повторіть його в «Помилках»")
            # another content is another request
            r.tag, r.amount, r.method, r.lines = new_tag(), amount, b.method, lines
        r.posting, r.manual = posting_of(who, b.reason), who.id is not None
        r.uncertain, r.retry_at = True, utcnow() + timedelta(minutes=2)
    else:
        r = draft(who, b.reason, kind="sale", company_id=o.company_id, branch_id=o.branch_id, order_id=o.id, method=b.method, amount=amount, lines=lines)
        db.add(r)
    r.key = b.key
    r.send = (await rules_of(db)).send_receipt if b.send is None else b.send
    await db.commit()
    return await send(db, r.id, who)


async def lookup(db: AsyncSession, o: Orders, number: str) -> dict[str, Any]:
    """A receipt issued in the cabinet of the register: the sum is taken from it, never typed."""
    number = re.sub(r"\s", "", number)
    if not re.fullmatch(r"[A-Za-z0-9_-]{5,64}", number):
        raise bad("Перевірте фіскальний номер")
    used = await db.execute(select(Orders.number).select_from(Receipts).outerjoin(Orders, Orders.id == Receipts.order_id).where(Receipts.number == number))
    if row := used.first():
        raise conflict(f"Чек уже внесено{f': {row[0]}' if row[0] else ''}")
    m = await money_of(db, o)
    _refuse_sale(m, cents(m.missing))
    try:
        found = await kasa.find_receipt(number)
        if found is None:
            raise bad("Чек не знайдено у Вчасно.Касі")
        amount = cents(found["data"]["close"]["sum"])
    except (httpx.HTTPError, ArithmeticError, KeyError, TypeError, ValueError):
        raise conflict(kasa.SILENT)
    c = await register_of(db, o.company_id, o.branch_id)
    if found.get("check_flow") not in (0, "0"):
        raise bad("Це не чек продажу")
    if c and c.info.get("fisid") not in (None, str(found.get("rro_fiscal_number"))):
        raise bad("Цей чек видано іншою касою")
    _refuse_sale(m, amount)
    return {"number": number, "amount": float(amount), "register": c.name if c else ""}


async def record_outside(db: AsyncSession, who: Users, o: Orders, b: OutsideInput) -> Receipts:
    """Only its number comes to us, nothing goes to the tax office."""
    if same := await _by_key(db, b.key):
        return same
    if b.at > utcnow() + timedelta(minutes=5):
        raise bad("Дата чека ще не настала")
    # a request that is on its way ends first: the money may have got its receipt
    r = await failed_sale(db, o.id)
    known = await lookup(db, o, b.number)
    if not r:
        paid = select(OrderPayments.method).where(OrderPayments.order_id == o.id, OrderPayments.canceled.is_(None), OrderPayments.method != "bank")
        method = (await db.execute(paid.order_by(OrderPayments.at.desc()).limit(1))).scalar_one_or_none() or "cash"
        r = draft(who, kind="sale", company_id=o.company_id, branch_id=o.branch_id, order_id=o.id, method=method, amount=0)
        db.add(r)
    amount = cents(known["amount"])
    r.key, r.number, r.amount, r.lines = b.key, known["number"], amount, _lines(o, amount)
    r.state, r.outside, r.error, r.uncertain, r.retry_at, r.at = "done", True, None, False, None, b.at
    r.posting, r.manual = posting_of(who, b.reason), who.id is not None
    # it belongs to the shift of its day, if that shift is known here
    q = select(CashShifts.id).where(CashShifts.company_id == r.company_id, CashShifts.branch_id == r.branch_id, CashShifts.opened_at <= b.at)
    q = q.where(or_(CashShifts.closed_at.is_(None), CashShifts.closed_at >= b.at))
    r.shift_id = (await db.execute(q.limit(1))).scalar_one_or_none()
    await _log(db, r, who)
    await db.commit()
    return r


async def retry(db: AsyncSession, who: Users, r: Receipts) -> Receipts:
    if r.state == "done":
        raise conflict(f"Чек уже фіскалізовано: ФН {r.number}")
    return await send(db, r.id, who, again=True)


async def send_link(db: AsyncSession, r: Receipts) -> None:
    if r.state != "done" or not r.number:
        raise conflict("Чек ще не фіскалізовано")
    to = await _recipient(db, r)
    if not to:
        raise conflict("У контакта немає e-mail і телефону")
    key, problem = await _key(db, await register_of(db, r.company_id, r.branch_id))
    if problem or not key:
        raise _down(problem or {"text": kasa.SILENT})
    if wrong := await kasa.send_link(key, r.number, next(iter(to.values()))):
        raise conflict(f"Чек не надіслано: {wrong}")
    r.sent_at = utcnow()
    await db.commit()


async def move_cash(db: AsyncSession, who: Users, company_id: uuid.UUID, branch_id: uuid.UUID, b: CashInput) -> Receipts:
    if same := await _by_key(db, b.key):
        return same
    amount = cents(b.amount)
    if amount <= 0:
        raise bad("Вкажіть суму")
    c = await register_of(db, company_id, branch_id, lock=True)
    if same := await _by_key(db, b.key):
        return same
    _, problem = await _key(db, c)
    if problem:
        raise _down(problem)
    hung = select(Receipts.id).where(
        Receipts.company_id == company_id, Receipts.branch_id == branch_id, Receipts.kind.in_(("cashIn", "cashOut")), Receipts.state == "error"
    )
    if (await db.execute(hung.limit(1))).first():
        raise conflict("Каса ще не відповіла на попереднє внесення або видачу: спершу повторіть у «Помилках»")
    if b.kind == "cashOut":
        await need_cash(db, c, amount)
    r = draft(who, key=b.key, kind=b.kind, company_id=company_id, branch_id=branch_id, method="cash", amount=amount, comment=b.comment)
    db.add(r)
    await db.commit()
    r = await send(db, r.id, who)
    if r.state == "error" and not r.uncertain:
        # it has not happened: there is nothing to keep, the person sees why
        problem = r.error or {"text": kasa.SILENT}
        await db.delete(r)
        await db.commit()
        raise _down(problem)
    return r


# ---------------------------------------------------------------- by itself

async def repeat_failed(db: AsyncSession) -> int:
    ids = list((await db.execute(select(Receipts.id).where(Receipts.state == "error", Receipts.retry_at <= utcnow()))).scalars())
    for i in ids:
        await send(db, i, SYSTEM, again=True)
    return len(ids)


async def close_daily(db: AsyncSession) -> None:
    """At the hour of the rules; a shift the server has missed is closed as soon as it runs again."""
    rules = await rules_of(db)
    if not rules.close_shift or not await modules.switched_on(db, "kasa"):
        return
    now = utcnow().astimezone(KYIV)
    hour, minute = map(int, rules.close_at.split(":"))
    line = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if now < line:
        line -= timedelta(days=1)
    q = select(CashShifts.company_id, CashShifts.branch_id).where(CashShifts.closed_at.is_(None), CashShifts.opened_at < line)
    for company_id, branch_id in (await db.execute(q)).tuples().all():
        c = await register_of(db, company_id, branch_id, lock=True)
        if c and c.error and c.asked_at and aware(c.asked_at) > now - timedelta(minutes=10):
            await db.commit()
            continue
        s = await open_shift(db, company_id, branch_id)
        key, _ = await _key(db, c)
        if c and s and key and aware(s.opened_at) < line:
            await _z_report(db, c, key, s, SYSTEM)
        await db.commit()


