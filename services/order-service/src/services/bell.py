"""The bell: events for one person (types/notifications.ts). Messages of people are «Чати»; who is told about what —
Налаштування → Чати → Сповіщення.
"""
import re
import uuid
from datetime import timedelta
from typing import Any, Iterable, Optional

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as lite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.bank import BankOperations
from src.models.chat import Notifications
from src.models.order import Orders
from src.models.user import Users
from src.schemas.chat import ChatRules, ReadInput
from src.services.access import aware, full_name, role_of, roles_of, utcnow
from src.services.chat_settings import people, rules_of
from src.services.order_base import OFFICE, money_text
from src.services.order_states import LABEL
from src.services.production import executors_of
from src.services.rights import has_right

URGENT = timedelta(hours=3)
BEFORE_READY = ("pending", "paid", "execution", "printing", "printed", "postprint")
KEPT = timedelta(days=90)
# older operations of a loaded statement wait in «Банк» without ringing
FRESH = timedelta(days=3)
# the allocation by the number of the order follows the loading of a statement
SETTLES = timedelta(minutes=1)


def mentions(text: str, user: Users, colleagues: Iterable[Users] = ()) -> bool:
    """@Ірина or @Ірина Кардаш; a longer name does not count, a full name means only that person."""
    others = [u for u in colleagues if u.id != user.id and u.name == user.name and (u.lastname or "") != (user.lastname or "")]
    for m in re.finditer(rf"@{re.escape(user.name)}(?!\w)", text):
        rest = text[m.end():]
        if not any(u.lastname and re.match(rf"\s+{re.escape(u.lastname)}(?!\w)", rest) for u in others):
            return True
    return False


async def ring(
    db: AsyncSession, users: Iterable[Users], type_: str, title: str, text: str, actor: str = "Система", key: Optional[str] = None,
    rules: Optional[ChatRules] = None, **link: Any,
) -> None:
    """Without commit. With a key a person is told only once."""
    allowed = (rules or await rules_of(db)).events[type_]
    for u in users:
        if not any(allowed.get(r) for r in roles_of(u)):
            continue
        values = {
            "id": uuid.uuid4(), "user_id": u.id, "type": type_, "key": key, "actor": actor, "title": title, "text": text[:2000],
            "link": {k: str(v) for k, v in link.items() if v}, "at": utcnow(), "read": False,
        }
        insert = pg_insert if db.get_bind().dialect.name == "postgresql" else lite_insert
        await db.execute(insert(Notifications).values(**values).on_conflict_do_nothing())


# ---------------------------------------------------------------- events

async def mentioned(
    db: AsyncSession, actor: Users, text: str, order: Optional[str] = None, room: Optional[str] = None, member_ids: Optional[list[str]] = None
) -> None:
    if "@" not in text:
        return
    staff, who = await people(db), full_name(actor)
    told = [u for u in staff if u.id != actor.id and (member_ids is None or str(u.id) in member_ids) and mentions(text, u, staff)]
    await ring(db, told, "mention", f"{who} — згадка про вас", text, who, order=order, room=room)


async def moved(db: AsyncSession, actor: Any, o: Orders, before: str) -> None:
    """The state of my order was changed by somebody else."""
    if o.manager_id and o.manager_id != actor.id and o.status != before:
        manager, who = await db.get(Users, o.manager_id), full_name(actor)
        title = f"{who} змінює стан на «{LABEL[o.status]}»" if actor.id else f"Стан змінено на «{LABEL[o.status]}»"
        await ring(db, [manager], "status", title, f"{LABEL[before]} → {LABEL[o.status]}", who, order=o.number)


async def broken(db: AsyncSession, actor: Users, equipment_id: uuid.UUID, machine: str, comment: str) -> None:
    told = [u for u in await people(db) if u.id != actor.id]
    await ring(db, told, "breakdown", f"Поломка обладнання — {machine}", comment, full_name(actor), equipmentId=equipment_id)


async def urgent(db: AsyncSession) -> None:
    """Orders that have to be ready soon: their manager and those who make them."""
    now = utcnow()
    q = select(Orders).where(
        Orders.status.in_(BEFORE_READY), Orders.deadline_has_time, Orders.finish_at > now, Orders.finish_at <= now + URGENT
    )
    orders = list((await db.execute(q)).scalars())
    if not orders:
        return
    rules, makers, staff = await rules_of(db), await executors_of(db, orders), {u.id: u for u in await people(db)}
    for o in orders:
        left = int((aware(o.finish_at) - now).total_seconds() // 60)
        text = " ".join(x for x in (f"{left // 60} год" if left >= 60 else "", f"{left % 60} хв" if left % 60 else "") if x)
        told = [staff[i] for i in dict.fromkeys([o.manager_id, *makers.get(o.id, {})]) if i in staff]
        key = f"urgent:{o.number}:{aware(o.finish_at):%Y%m%d%H%M}"
        await ring(db, told, "urgent", f"До дедлайну {text}", o.summary, key=key, rules=rules, order=o.number)
    await db.commit()


async def silent(db: AsyncSession) -> None:
    """A service has stopped answering: one event per failure."""
    from src.services import modules

    down = {m["id"]: m["name"] for m in await modules.all_modules(db) if m["state"] == "silent"}
    q = select(Notifications).where(Notifications.type == "module", Notifications.key.is_not(None))
    for n in (await db.execute(q)).scalars().all():
        # it answers again: the next failure is a new event
        if n.key.removeprefix("module:") not in down:
            n.key, n.read = None, True
    if down:
        rules, staff = await rules_of(db), await people(db)
        for i, name in down.items():
            await ring(db, staff, "module", f"{name} не відповідає", "Перевірте підключення в «Модулях»", key=f"module:{i}", rules=rules, moduleId=i)
    await db.commit()


async def waiting(db: AsyncSession) -> None:
    """A client waits longer than the norm: one event per wait."""
    from src.models.chat import Chats
    from src.services import chats
    from src.services.chat_settings import hours_of, work_minutes

    q = select(Chats).where(Chats.waiting_since.is_not(None), Chats.last_at.is_not(None)).order_by(Chats.waiting_since).limit(500)
    found = list((await db.execute(q)).scalars())
    if not found:
        return
    rules, hours, now, staff = await rules_of(db), await hours_of(db), utcnow(), await people(db)
    late = {c.id: (c, n) for c in found if (n := work_minutes(hours, c.waiting_since, now)) > rules.sla_minutes}
    for u in staff if late else ():
        where = await chats.visible(db, u)
        if where is None or not any(rules.events["waiting"].get(r) for r in roles_of(u)):
            continue
        mine = (await db.execute(select(Chats).where(where, Chats.id.in_(late)))).scalars().all()
        for r in await chats.rows(db, u, list(mine), rules):
            c, minutes = late[r["id"]]
            key = f"wait:{c.id}:{aware(c.waiting_since):%Y%m%d%H%M%S}"
            title = f"{r['name']} чекає відповіді {minutes} хв"
            await ring(db, [u], "waiting", title, r["lastText"], r["name"], key, rules, chatId=c.id)
    await db.commit()


async def _solved(db: AsyncSession, type_: str, open_keys: set[str]) -> None:
    """What is solved leaves the unread ones; if it breaks again, it is a new event."""
    q = select(Notifications).where(Notifications.type == type_, Notifications.key.is_not(None))
    for n in (await db.execute(q)).scalars().all():
        if n.key not in open_keys:
            n.key, n.read = None, True


async def unknown_payments(db: AsyncSession) -> None:
    """Money came and the system does not know what for: those who work with «Банк» are told."""
    from src.services.receipts import rules_of as money_rules

    op = BankOperations
    found = list((await db.execute(select(op).where(op.state == "new").order_by(op.at))).scalars())
    await _solved(db, "unknown_payment", {f"bank:{x.id}" for x in found})
    now = utcnow()
    fresh = [x for x in found if not x.manual and aware(x.at) > now - FRESH and aware(x.created_at) <= now - SETTLES]
    if fresh and (await money_rules(db)).notify_unknown:
        rules = await rules_of(db)
        told = [u for u in await people(db) if role_of(u) in OFFICE and await has_right(db, u, "bank")]
        for x in fresh:
            text = " · ".join(t for t in (x.party, x.purpose) if t)
            title = f"Нерозпізнана оплата — {money_text(x.amount)}"
            await ring(db, told, "unknown_payment", title, text, x.party or "Банк", f"bank:{x.id}", rules, operationId=x.id)
    await db.commit()


async def preflight(db: AsyncSession) -> None:
    """A layout has an error and the order is not printed yet."""
    from src.services import prepress

    found = await prepress.unsolved(db)
    await _solved(db, "preflight", {f"preflight:{it.id}" for _, it, _ in found})
    if found:
        rules, staff = await rules_of(db), await people(db)
        for o, it, row in found:
            first = next((f"{c['name']}: {c['actual']}" for c in row.checks if c["status"] == "error"), "")
            title = f"Помилка макета — {o.number}, виріб {it.position + 1}"
            link = {"order": o.number, "check": prepress.ref_of(o, it)}
            await ring(db, staff, "preflight", title, first, "Префлайт", f"preflight:{it.id}", rules, **link)
    await db.commit()


# ---------------------------------------------------------------- the list of a person

async def _mine(db: AsyncSession, user: Users) -> list[Notifications]:
    events = (await rules_of(db)).events
    told = [e for e, roles in events.items() if any(roles.get(r) for r in roles_of(user))]
    q = select(Notifications).where(Notifications.user_id == user.id, Notifications.type.in_(told), Notifications.at > utcnow() - KEPT)
    return list((await db.execute(q.order_by(Notifications.at.desc()).limit(500))).scalars())


async def listed(db: AsyncSession, user: Users, tab: str, limit: int) -> dict:
    found = await _mine(db, user)
    named = [n for n in found if n.type == "mention"]
    return {
        "items": [
            {"id": n.id, "type": n.type, "actor": n.actor, "title": n.title, "text": n.text, "at": aware(n.at), "read": n.read, **n.link}
            for n in (named if tab == "mentions" else found)[:limit]
        ],
        "unread": sum(not n.read for n in found), "mentions_unread": sum(not n.read for n in named), "mentions": len(named), "total": len(found),
    }


async def read(db: AsyncSession, user: Users, order: Optional[str] = None, room: Optional[str] = None) -> None:
    """Without commit."""
    q = select(Notifications).where(Notifications.user_id == user.id, ~Notifications.read)
    for n in (await db.execute(q)).scalars():
        if (order and n.link.get("order") == order) or (room and n.link.get("room") == room):
            n.read = True


async def mark(db: AsyncSession, user: Users, b: ReadInput) -> int:
    q = update(Notifications).where(Notifications.user_id == user.id)
    if b.all or b.ids:
        await db.execute((q if b.all else q.where(Notifications.id.in_(b.ids))).values(read=True))
    if b.order:
        await read(db, user, order=b.order)
    await db.commit()
    return sum(not n.read for n in await _mine(db, user))
