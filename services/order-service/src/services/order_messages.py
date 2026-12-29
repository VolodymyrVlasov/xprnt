"""Texts for the client about an order, by the templates of «Повідомлення».

Nothing is sent from here: the channels come with «Чати», so there is only the text, and a manager copies it.
"""
import re
from datetime import datetime
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from src.models.client import Contacts
from src.models.order import Orders
from src.models.staff import Branches
from src.models.user import Users
from src.services import acquiring
from src.services.access import aware, role_of, utcnow
from src.services.order_base import OFFICE, cents, day_text, forbidden, log, money_text, order_to_write
from src.services.order_states import DEAD, QUOTES
from src.services.panel import EVENTS, message_settings
from src.services.production import ready_by_schedule
from src.services.staff import KYIV, bad, conflict, full_address, hours_text

NO_CHANNEL = "Надсилання зʼявиться з розділом «Чати»: скопіюйте текст"


def _int(n: int) -> str:
    return f"{n:,}".replace(",", "\u00a0")


def _moment(at: datetime) -> str:
    return aware(at).astimezone(KYIV).strftime("%d.%m.%Y о %H:%M")


def _place(b: Branches) -> str:
    return " ".join(x for x in (full_address(b), f"(вивіска {b.sign})" if b.sign else "") if x)


def _plural(n: int, one: str, few: str, many: str) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return one
    return few if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else many


async def _ready(db: AsyncSession, o: Orders, b: Branches, unpaid: bool) -> Optional[str]:
    """Before the payment (Володимир, 29.12.2026): any bank transfer, and what the workshop cannot make in the standard
    time, counts in working days; the rest keep their time if paid soon. «Within an hour» is conditional: the schedule is
    asked here and once more when the money comes."""
    if not unpaid:
        return (_moment(o.finish_at) if o.deadline_has_time else day_text(o.finish_at)) if o.finish_at else None
    at, standard = await ready_by_schedule(db, o)
    # a deadline that has passed promises nothing
    if not at or at <= utcnow():
        return None
    if standard and o.payment_method != "bank":
        return f"{_moment(at)} за оплати протягом години"
    first, last = utcnow().astimezone(KYIV).date().toordinal(), at.astimezone(KYIV).date().toordinal()
    n = max(1, sum((d - 1) % 7 + 1 in b.hours["days"] for d in range(first + 1, last + 1)))
    return f"{n} {_plural(n, 'робочий день', 'робочі дні', 'робочих днів')} після оплати"


def _items(o: Orders) -> str:
    rows = [
        "\n".join([
            f"{n}/{len(o.items)} {i.name.upper()}",
            *(f"· {p}" for p in i.params.split(" · ") if p),
            f"· Кількість: {_int(i.qty)} {i.unit}",
            f"· Вартість: {money_text(i.price - i.discount)}",
        ])
        for n, i in enumerate(o.items, 1)
    ]
    less = sum(cents(i.price) - cents(i.discount) for i in o.items) - cents(o.total)
    return "\n\n".join([*rows, *([f"Знижка: {money_text(less)}"] if less > 0 else [])])


def _delivery(o: Orders, b: Branches) -> str:
    d = o.delivery
    if d["type"] == "pickup":
        return ", ".join(x for x in ("Самовивіз", _place(b)) if x)
    if d["type"] == "np":
        return ", ".join(dict.fromkeys(x for x in ("Нова Пошта", d.get("city"), d.get("point")) if x))
    return ", ".join(x for x in ("Таксі", d.get("point")) if x)


async def _pay(db: AsyncSession, o: Orders) -> Optional[str]:
    if o.payment_status == "paid":
        return "Замовлення оплачено."
    if o.payment_method == "bank":
        return f"Оплата за рахунком № {o.number} від {day_text(o.created_at)}."
    if o.payment_method in acquiring.SERVICES:
        # made by the manager in «Провести оплату»; without it they write how to pay
        x = await acquiring.live_link(db, o, o.payment_method, cents(o.total))
        return f"Оплатити онлайн: {x.url}" if x else None
    return {"cash": "Оплата готівкою в офісі.", "card": "Оплата карткою в офісі."}.get(o.payment_method or "")


async def text_for(db: AsyncSession, o: Orders, event: str) -> dict:
    if event not in EVENTS:
        raise bad("Невідома подія")
    t = next(x for x in (await message_settings(db)).templates if x.event == event)
    contact = await db.get(Contacts, o.contact_id) if o.contact_id else None
    b = await db.get(Branches, o.branch_id)
    hours = hours_text(b.hours)
    accepted = event == "accepted"
    values = {
        "client": contact.name.split()[0] if contact else None,
        "order": o.number,
        "sum": money_text(o.total),
        "ready": await _ready(db, o, b, accepted and o.payment_status != "paid"),
        "ttn": o.delivery.get("ttn"),
        "address": _place(b),
        "map": b.map,
        "hours": hours[:1].lower() + hours[1:],
        **({"items": _items(o), "delivery": _delivery(o, b), "pay": await _pay(db, o)} if accepted else {}),
    }
    # a branch without a map loses the whole line
    text = t.text if b.map else re.sub(r"\n?.*\{map\}.*", "", t.text)
    # what has no value stays in braces: the manager sees what to write
    text = re.sub(r"\{([^{}]*)\}", lambda m: values.get(m[1]) or m[0], text)
    # nobody can be written to yet, so the document does not offer it
    return {"mode": "off", "text": text, "channel": None, "channels": []}


async def _to_send(db: AsyncSession, user: Users, ref: str) -> Orders:
    o = await order_to_write(db, user, ref)
    if role_of(user) not in OFFICE:
        raise forbidden("Недостатньо прав")
    why = "це розрахунок" if o.status in QUOTES else "замовлення скасовано" if o.status in DEAD else "це передрук" if o.reprint else None
    if why:
        raise conflict(f"Не можна надіслати: {why}")
    return o


async def confirmation(db: AsyncSession, user: Users, ref: str) -> dict:
    """«Надіслати клієнту»."""
    o = await _to_send(db, user, ref)
    return {**await text_for(db, o, "accepted"), "mode": "manual", "client": o.contact_name, "sent": None, "changed": False}


async def copied(db: AsyncSession, user: Users, ref: str) -> None:
    """Copied to the clipboard: nobody knows whether it was sent."""
    o = await _to_send(db, user, ref)
    log(db, o, user, "comments", "Скопійовано текст замовлення для клієнта")
    await db.commit()
