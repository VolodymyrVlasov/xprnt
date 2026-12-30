"""Messages to the client about an order, by the templates of «Повідомлення»: the text, the channel and the sending.

What goes by itself waits in outbox.py first.
"""
import hashlib
import json
import re
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.chat import OrderSends
from src.models.client import Contacts
from src.models.order import Orders
from src.models.staff import Branches
from src.models.user import Users
from src.schemas.order import SendInput
from src.services import acquiring, chats, clients, modules, rooms, terms
from src.services.access import aware, full_name, role_of, utcnow
from src.services.chat_settings import channels_on
from src.services.channels import LABEL
from src.services.clients import phone_of
from src.services.order_base import OFFICE, cents, day_text, forbidden, log, money_text, order_to_write
from src.services.order_states import DEAD, QUOTES
from src.services.panel import EVENTS, message_settings
from src.services.production import ready_by_schedule
from src.services.staff import KYIV, bad, conflict, full_address, hours_text
from src.services.telegram import NotSent, Unknown

SMS_LENGTH = 661
UNKNOWN = "Невідомо, чи дійшло до клієнта"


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


async def _on_contract(db: AsyncSession, o: Orders) -> bool:
    return terms.on_contract(await terms.valid_of(db, terms.buyer_of(o)))


async def _pay(db: AsyncSession, o: Orders) -> Optional[str]:
    if o.payment_status == "paid":
        return "Замовлення оплачено."
    if await _on_contract(db, o):
        return "Оплата за договором."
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
        "ready": await _ready(db, o, b, accepted and o.payment_status != "paid" and not await _on_contract(db, o)),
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
    to = await channels_for(db, contact)
    # nobody can be written to while no channel is on, so the document does not offer it
    mode = t.mode if to.any_on else "off"
    return {"mode": mode, "text": text, "channel": to.usual, "channels": [{"channel": c, "address": a} for c, a in to.ways]}


@dataclass
class Ways:
    # some channel is on, whether this client has it or not
    any_on: bool
    # channel, address; the last used one first
    ways: list[tuple[str, str]]
    # offered to a person
    usual: Optional[str]
    # chosen when nobody looks: SMS costs money, so only when the settings name it
    auto: Optional[str]


async def channels_for(db: AsyncSession, contact: Optional[Contacts]) -> Ways:
    s, sms = await message_settings(db), await modules.is_on(db, "sms")
    any_on = sms or bool(await channels_on(db))
    if not contact:
        return Ways(any_on, [], None, None)
    open_ = [r for r in await chats.reach(db, contact) if r["address"] and r["reply"]["mode"] == "free"]
    open_.sort(key=lambda r: r["lastAt"].timestamp() if r["lastAt"] else 0, reverse=True)
    ways = [(r["channel"], r["address"]) for r in open_]
    phone = phone_of(contact)
    if sms and phone and phone.startswith("+380"):
        ways.append(("sms", phone))
    has = dict(ways)
    # the last contact is a channel with a conversation; e-mail and SMS by themselves are only the spare way
    talked = open_[0]["channel"] if open_ and open_[0]["lastAt"] else None
    wanted = talked if s.first == "last" else s.first if s.first in has else None
    best = wanted or (s.spare if s.spare in has else None)
    free = next((c for c in has if c != "sms"), None)
    return Ways(any_on, ways, best or free or next(iter(has), None), best or free)


async def _to_send(db: AsyncSession, user: Users, ref: str) -> Orders:
    o = await order_to_write(db, user, ref)
    if role_of(user) not in OFFICE:
        raise forbidden("Недостатньо прав")
    why = "це розрахунок" if o.status in QUOTES else "замовлення скасовано" if o.status in DEAD else "це передрук" if o.reprint else None
    if why:
        raise conflict(f"Не можна надіслати: {why}")
    return o


def _shown(o: Orders) -> str:
    """What the client confirms."""
    lines = [[i.name, i.params, i.qty, str(cents(i.price)), str(cents(i.discount))] for i in o.items]
    d = o.delivery
    what = [lines, str(cents(o.total)), o.finish_at and aware(o.finish_at).isoformat(), d["type"], d.get("city"), d.get("point"), o.payment_method]
    return hashlib.sha256(json.dumps(what, ensure_ascii=False).encode()).hexdigest()


async def confirmation(db: AsyncSession, user: Users, ref: str) -> dict:
    """«Надіслати клієнту»."""
    o = await _to_send(db, user, ref)
    q = select(OrderSends).where(OrderSends.order_id == o.id).order_by(OrderSends.id.desc()).limit(1)
    last = (await db.execute(q)).scalar_one_or_none()
    sent = {"at": aware(last.at), "author": last.author, "channel": last.channel, "address": last.address} if last else None
    return {
        **await text_for(db, o, "accepted"), "mode": "manual", "client": o.contact_name, "sent": sent,
        "changed": bool(last and last.state != _shown(o)),
    }


async def copied(db: AsyncSession, user: Users, ref: str) -> None:
    """Copied to the clipboard: nobody knows whether it was sent."""
    o = await _to_send(db, user, ref)
    log(db, o, user, "comments", "Скопійовано текст замовлення для клієнта")
    await db.commit()


# ---------------------------------------------------------------- sending

async def deliver(
    db: AsyncSession, o: Orders, channel: str, text: str, key: str, author: Optional[Users] = None, confirm: bool = False
) -> tuple[str, bool]:
    """To a conversation, or by SMS that leaves only the history of the order. Commits.

    The address and whether it has gone for certain; raises NotSent.
    """
    contact = await db.get(Contacts, o.contact_id) if o.contact_id else None
    address = dict((await channels_for(db, contact)).ways).get(channel)
    if not address:
        raise NotSent(f"{LABEL.get(channel, channel)} недоступний")
    if channel == "sms":
        if len(text) > SMS_LENGTH:
            raise NotSent(f"SMS вміщує до {SMS_LENGTH} знаків")
        service = await modules.sms_service(db)
        # nothing is locked while the service answers
        await db.commit()
        try:
            await service.send(address, text, key)
        except Unknown:
            return address, False
        return address, True
    # the lock waits for a conversation that is being linked now
    contact = await clients.get_client(db, "contacts", contact.id, lock=True)
    c, i = await chats.identity_for(db, contact, channel)
    m = await chats.send(
        db, c, i, text, author=author, auto=author is None, confirm=confirm, order_number=o.number, subject=f"Замовлення {o.number}"
    )
    if author:
        await rooms.mark_read(db, author, str(i.chat_id))
    return address, m.state == "sent"


async def _by_hand(db: AsyncSession, user: Users, o: Orders, channel: str, text: str, confirm: bool) -> str:
    text = text.strip()
    if not text or re.search(r"\{[^{}]*\}", text):
        raise bad("Заповніть текст повідомлення")
    try:
        address, sure = await deliver(db, o, channel, text, f"m{uuid.uuid4().hex}", user, confirm)
    except NotSent as e:
        raise bad(str(e))
    what = "Замовлення надіслано клієнту" if confirm else "Клієнту надіслано повідомлення"
    if confirm:
        again = select(OrderSends.id).where(OrderSends.order_id == o.id).limit(1)
        what += " ще раз" if (await db.execute(again)).first() else ""
        db.add(OrderSends(order_id=o.id, author=full_name(user), channel=channel, address=address, state=_shown(o)))
    log(db, o, user, "comments", f"{what} · {LABEL[channel]}{'' if sure else f' · {UNKNOWN.lower()}'}")
    await db.commit()
    return address


async def confirm(db: AsyncSession, user: Users, ref: str, b: SendInput) -> None:
    await _by_hand(db, user, await _to_send(db, user, ref), b.channel, b.text, True)


async def notify(db: AsyncSession, user: Users, ref: str, b: SendInput) -> None:
    """«Повідомити клієнта?»"""
    await _by_hand(db, user, await order_to_write(db, user, ref, office=True), b.channel, b.text, False)
