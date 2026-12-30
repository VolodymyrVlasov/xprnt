"""Conversations with clients: one client — one conversation over all channels (admin-v2 features/chats/types.ts)."""
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Iterable, Optional

from sqlalchemy import ColumnElement, and_, case, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.chat import ChatIdentities, ChatMessages, ChatReads, Chats
from src.models.client import ContactPoints, Contacts
from src.models.equipment import StoredFiles
from src.models.order import Orders
from src.models.staff import Employees
from src.models.user import Users
from src.schemas.chat import ChatPatch, ChatRules, LinkInput, Outgoing, StartInput, UnlinkInput
from src.schemas.clients import ContactInput, Point
from src.services import channels, clients
from src.services.access import SYSTEM, aware, full_name, utcnow
from src.services.chat_settings import CHANNELS, access_of, channels_on, hours_of, is_open, rules_of, work_minutes
from src.services.files import file_out, stored_file
from src.services.order_base import forbidden, sees_prices
from src.services.order_states import FINAL
from src.services.rooms import baseline, mark_read
from src.services.staff import bad, conflict, missing
from src.services.telegram import NotSent, Unknown
from src.utils.phone import normalize_phone, validate_phone

NOT_FOUND = "Розмову не знайдено"
SHOWN_CHATS, SHOWN_MESSAGES = 200, 1000
# an answer «we are closed» to an old message would be strange
FRESH = timedelta(minutes=10)
NO_AI = {"draft": None, "summary": None, "order": None, "requisites": {}}


# ---------------------------------------------------------------- whose conversations

def _assignee(rules: ChatRules) -> ColumnElement:
    """Chosen by a person, the manager of the order, or the one from the settings."""
    default = uuid.UUID(rules.default_assignee_id) if rules.default_assignee_id else None
    if not rules.by_order:
        return func.coalesce(Chats.assignee_id, default) if default else Chats.assignee_id
    manager = (
        select(Orders.manager_id).join(Users, Users.id == Orders.manager_id)
        .where(Orders.number == Chats.order_number, Users.is_active).correlate(Chats).scalar_subquery()
    )
    return func.coalesce(Chats.assignee_id, manager, default) if default else func.coalesce(Chats.assignee_id, manager)


async def visible(db: AsyncSession, user: Users) -> Optional[ColumnElement[bool]]:
    """None — the person does not see clients at all."""
    a = await access_of(db, user)
    if a.clients == "none":
        return None
    talked = Chats.last_at.is_not(None)
    return talked if a.scope == "all" else and_(talked, _assignee(await rules_of(db)) == user.id)


async def one(db: AsyncSession, user: Users, chat_id: uuid.UUID, reply: bool = True, lock: bool = False) -> Chats:
    where = await visible(db, user)
    q = select(Chats).where(Chats.id == chat_id, where) if where is not None else None
    if q is not None and lock:
        q = q.with_for_update(of=Chats).execution_options(populate_existing=True)
    c = (await db.execute(q)).scalar_one_or_none() if q is not None else None
    if not c:
        raise missing(NOT_FOUND)
    if reply:
        await may_reply(db, user)
    return c


async def may_reply(db: AsyncSession, user: Users) -> None:
    if (await access_of(db, user)).clients != "reply":
        raise forbidden("Писати клієнтам не дозволено")


async def unread_of(db: AsyncSession, user: Users, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, int]:
    ids = list(ids)
    if not ids:
        return {}
    reads = await db.execute(select(ChatReads.room, ChatReads.at).where(ChatReads.user_id == user.id, ChatReads.room.in_([str(i) for i in ids])))
    seen = {uuid.UUID(room): at for room, at in reads.tuples()}
    start = await baseline(db, user)
    never = [i for i in ids if i not in seen]
    m = ChatMessages
    unseen = or_(*(and_(m.chat_id == i, m.created_at > at) for i, at in seen.items()), and_(m.chat_id.in_(never), m.created_at > start))
    q = select(m.chat_id, func.count()).where(m.direction == "in", unseen).group_by(m.chat_id)
    return dict((await db.execute(q)).tuples().all())


async def unread_total(db: AsyncSession, user: Users) -> int:
    where = await visible(db, user)
    if where is None:
        return 0
    # of the conversations shown in the list
    ids = (await db.execute(select(Chats.id).where(where).order_by(Chats.last_at.desc()).limit(SHOWN_CHATS))).scalars()
    return sum((await unread_of(db, user, ids)).values())


# ---------------------------------------------------------------- the look

async def _contacts(db: AsyncSession, ids: Iterable[Optional[uuid.UUID]]) -> dict[uuid.UUID, dict]:
    """ContactOption by id."""
    ids = {i for i in ids if i}
    if not ids:
        return {}
    links = await clients._links(db, "contacts", ids)
    found = (await db.execute(select(Contacts).where(Contacts.id.in_(ids)))).scalars()
    return {
        c.id: {"id": c.id, "name": c.name, "company": next((x.name for _, x in links.get(c.id, [])), None), "phone": clients.phone_of(c)}
        for c in found
    }


def _hidden(m: ChatMessages) -> str:
    """The order sent for confirmation has prices in it."""
    return f"Замовлення {m.order_number} на підтвердження"


async def rows(db: AsyncSession, user: Users, chats: list[Chats], rules: Optional[ChatRules] = None) -> list[dict]:
    ids = [c.id for c in chats]
    if not ids:
        return []
    rules = rules or await rules_of(db)
    hours, now = await hours_of(db), utcnow()
    contacts, unread = await _contacts(db, (c.contact_id for c in chats)), await unread_of(db, user, ids)
    m = ChatMessages
    order = func.row_number().over(partition_by=m.chat_id, order_by=(m.at.desc(), m.created_at.desc())).label("n")
    newest = select(m.id, order).where(m.chat_id.in_(ids), m.direction != "system").subquery()
    last = {x.chat_id: x for x in (await db.execute(select(m).join(newest, newest.c.id == m.id).where(newest.c.n == 1))).scalars()}
    out = []
    for c in chats:
        contact, said = contacts.get(c.contact_id), last.get(c.id)
        mine = next((i for i in c.identities if said and i.id == said.identity_id), c.identities[0] if c.identities else None)
        since = c.waiting_since
        out.append({
            "id": c.id, "contactId": c.contact_id, "name": contact["name"] if contact else (mine and mine.name) or "Невідомий",
            "company": contact and contact["company"], "channel": said.channel if said else mine.channel,
            "address": mine.address if mine else "", "orderNumber": c.order_number,
            "lastText": (_hidden(said) if said.confirm else said.text or (said.file or {}).get("name", "")) if said else "",
            "lastAt": aware(c.last_at or c.created_at), "lastMine": bool(said and said.direction == "out"),
            "unread": unread.get(c.id, 0), "waiting": since is not None,
            "late": since is not None and work_minutes(hours, since, now) > rules.sla_minutes, "flag": None,
        })
    return out


async def listed(db: AsyncSession, user: Users, tab: str, channel: Optional[str], q: str) -> dict:
    where = await visible(db, user)
    if where is None:
        return {"items": [], "waiting": 0}
    rules = await rules_of(db)
    waiting = await db.execute(select(func.count()).select_from(Chats).where(where, Chats.waiting_since.is_not(None)))
    parts = [where]
    if channel:
        parts.append(Chats.identities.any(ChatIdentities.channel == channel))
    if tab == "waiting":
        parts.append(Chats.waiting_since.is_not(None))
    elif tab == "mine":
        parts.append(_assignee(rules) == user.id)
    if q := q.strip():
        parts.append(or_(
            Chats.contact_id.in_(select(Contacts.id).where(clients.matches("contacts", q))),
            func.lower(Chats.order_number).contains(q.lower(), autoescape=True),
            Chats.identities.any(or_(ChatIdentities.address.icontains(q, autoescape=True), ChatIdentities.name.icontains(q, autoescape=True))),
            Chats.id.in_(select(ChatMessages.chat_id).where(ChatMessages.text.icontains(q, autoescape=True))),
        ))
    found = (await db.execute(select(Chats).where(*parts).order_by(Chats.last_at.desc(), Chats.id).limit(SHOWN_CHATS))).scalars()
    return {"items": await rows(db, user, list(found), rules), "waiting": waiting.scalar_one()}


async def open_orders(db: AsyncSession, contact_id: Optional[uuid.UUID]) -> list[Orders]:
    closed = [s for s in FINAL if s != "shipped"]
    q = select(Orders).where(Orders.contact_id == contact_id, Orders.status.not_in(closed)).order_by(Orders.created_at.desc()).limit(50)
    return list((await db.execute(q)).scalars()) if contact_id else []


def message_out(m: ChatMessages, prices: bool) -> dict:
    out = {
        "id": m.id, "channel": m.channel, "direction": m.direction, "at": aware(m.at), "author": m.author,
        "text": _hidden(m) if m.confirm and not prices else m.text, "orderNumber": m.order_number,
    }
    extra = {"file": m.file, "auto": m.auto, "confirm": m.confirm, "unknown": m.state == "unknown", "sending": m.state == "sending"}
    return {**out, **{k: v for k, v in extra.items() if v}}


async def view(db: AsyncSession, user: Users, c: Chats) -> dict:
    prices = await sees_prices(db, user)
    on, off = await channels_on(db), await channels.off_numbers(db)
    q = select(ChatMessages).where(ChatMessages.chat_id == c.id).order_by(ChatMessages.at.desc(), ChatMessages.created_at.desc())
    said = list((await db.execute(q.limit(SHOWN_MESSAGES))).scalars())[::-1]
    shown = {(i.channel, i.address): i for i in sorted(c.identities, key=lambda i: aware(i.last_in_at or i.created_at))}
    assignee = (await db.execute(select(_assignee(await rules_of(db))).where(Chats.id == c.id))).scalar_one()
    return {
        **(await rows(db, user, [c]))[0],
        "identities": [{"channel": i.channel, "address": i.address, "reply": channels.reply_of(i.channel, i, on, off)} for i in shown.values()],
        "messages": [message_out(m, prices) for m in said],
        "orders": [
            {"number": o.number, "status": o.status, "summary": o.summary, "total": f"{o.total:.2f}" if prices else None,
             "finishAt": o.finish_at and aware(o.finish_at)}
            for o in await open_orders(db, c.contact_id)
        ],
        "assigneeId": assignee, "matches": await _matches(db, c, said), "duplicate": await _twin(db, c.contact_id),
        "canReply": (await access_of(db, user)).clients == "reply", "ai": NO_AI,
    }


async def _twin(db: AsyncSession, contact_id: Optional[uuid.UUID]) -> Optional[dict]:
    if not contact_id:
        return None
    c = await db.get(Contacts, contact_id)
    like = select(Contacts.id).where(Contacts.duplicate_of_id == contact_id, Contacts.merged_into_id.is_(None)).limit(1)
    other = c.duplicate_of_id or (await db.execute(like)).scalar_one_or_none()
    return (await _contacts(db, [other])).get(other) if other else None


# ---------------------------------------------------------------- who it is

def _phone(text: str) -> Optional[str]:
    raw = re.sub(r"[\s().-]", "", text)
    return normalize_phone(raw) if validate_phone(raw) else None


async def _owners(db: AsyncSession, address: str) -> list[uuid.UUID]:
    """Contacts that have this phone, @name or mailbox for certain."""
    phone = _phone(address)
    points = [("phone", phone), ("telegram", phone), ("viber", phone), ("whatsapp", phone)] if phone else (
        [("telegram", address)] if address.startswith("@") else [("email", address.lower())] if "@" in address else []
    )
    if not points:
        return []
    p = ContactPoints
    same = or_(*(and_(p.kind == kind, func.lower(p.value) == value.lower()) for kind, value in points))
    q = select(Contacts.id).join(p, p.contact_id == Contacts.id).where(same, Contacts.merged_into_id.is_(None)).distinct()
    return list((await db.execute(q)).scalars())


async def _matches(db: AsyncSession, c: Chats, said: list[ChatMessages]) -> list[dict]:
    """Who an unknown person may be, with the reason; the manager decides."""
    if c.contact_id:
        return []
    why: dict[uuid.UUID, str] = {}
    for i in c.identities:
        for x in await _owners(db, i.address):
            why.setdefault(x, "той самий телефон" if _phone(i.address) else "та сама адреса")
    text = " ".join(m.text for m in said if m.direction == "in")
    if numbers := set(re.findall(r"\b[WO]-\d{4,}", text)):
        found = await db.execute(select(Orders.contact_id, Orders.number).where(Orders.number.in_(numbers), Orders.contact_id.is_not(None)))
        for x, number in found.tuples():
            why.setdefault(x, f"пише про {number}")
    for phone in list(dict.fromkeys(re.findall(r"\+?\d[\d\s()-]{8,}\d", text)))[:5]:
        for x in await _owners(db, phone):
            why.setdefault(x, "телефон у повідомленні")
    keys = [k for i in c.identities if (k := clients.contact_key(i.name))]
    if keys:
        for x in (await db.execute(select(Contacts.id).where(Contacts.name_key.in_(keys), Contacts.merged_into_id.is_(None)).limit(3))).scalars():
            why.setdefault(x, "те саме імʼя")
    ids = list(why)[:3]
    info = await _contacts(db, ids)
    return [{**info[i], "reason": why[i]} for i in ids]


async def _topic(db: AsyncSession, c: Chats) -> None:
    """The only open order is what they write about."""
    orders = await open_orders(db, c.contact_id)
    if not c.order_number and len(orders) == 1:
        c.order_number = orders[0].number


def _point(i: ChatIdentities) -> Optional[Point]:
    """What of a channel goes to the card of the contact; a number of a chat says nothing to a person."""
    if i.channel == "email":
        return Point(kind="email", value=i.address)
    return Point(kind=i.channel, value=i.address) if i.address.startswith("@") or _phone(i.address) else None


async def _first_unread(db: AsyncSession, user_id: uuid.UUID, chat_id: uuid.UUID) -> tuple[Optional[datetime], Optional[datetime]]:
    """What the person has seen of a conversation, and its first message they have not."""
    seen = (await db.execute(select(ChatReads.at).where(ChatReads.user_id == user_id, ChatReads.room == str(chat_id)))).scalar_one_or_none()
    q = select(func.min(ChatMessages.created_at)).where(ChatMessages.chat_id == chat_id, ChatMessages.direction == "in")
    return seen, (await db.execute(q.where(ChatMessages.created_at > seen) if seen else q)).scalar_one()


async def join(db: AsyncSession, into: Chats, from_: Chats) -> None:
    """Two conversations of one client become one. Without commit."""
    who = await db.execute(select(ChatReads.user_id).where(ChatReads.room.in_([str(into.id), str(from_.id)])).distinct())
    for user_id in who.scalars().all():
        # nothing unread may become read because the other conversation was opened later
        both = [await _first_unread(db, user_id, x) for x in (into.id, from_.id)]
        unseen = [aware(x) for _, x in both if x]
        at = min(unseen) - timedelta(microseconds=1) if unseen else max(aware(x) for x, _ in both if x)
        await db.execute(delete(ChatReads).where(ChatReads.user_id == user_id, ChatReads.room.in_([str(into.id), str(from_.id)])))
        db.add(ChatReads(user_id=user_id, room=str(into.id), at=at))
        await db.flush()
    waits = [aware(x) for x in (into.waiting_since, from_.waiting_since) if x]
    lasts = [aware(x) for x in (into.last_at, from_.last_at) if x]
    into.waiting_since, into.last_at = min(waits, default=None), max(lasts, default=None)
    into.order_number = into.order_number or from_.order_number
    into.assignee_id = into.assignee_id or from_.assignee_id
    await db.flush()
    for model in (ChatMessages, ChatIdentities):
        await db.execute(update(model).where(model.chat_id == from_.id).values(chat_id=into.id).execution_options(synchronize_session=False))
    db.expunge(from_)
    await db.execute(delete(Chats).where(Chats.id == from_.id).execution_options(synchronize_session=False))
    await db.refresh(into, ["identities"])


async def link(db: AsyncSession, user: Optional[Users], c: Chats, contact: Contacts) -> Chats:
    """The channels go to the card of the contact; a conversation the contact already has takes this one. Without commit."""
    points = clients._points(contact)
    new = [p for i in c.identities if (p := _point(i)) and not any(x.kind == p.kind and x.value.lower() == p.value.lower() for x in points)]
    if new:
        before = clients.snapshot(contact)
        clients._set_points(contact, [*points, *new])
        clients.index(contact)
        clients.log(db, user or SYSTEM, contact.id, "Привʼязано канал із чату", clients.changes(before, clients.snapshot(contact)))
    q = select(Chats).where(Chats.contact_id == contact.id, Chats.id != c.id).with_for_update(of=Chats)
    other = (await db.execute(q)).scalar_one_or_none()
    if other:
        await join(db, other, c)
        c = other
    else:
        c.contact_id = contact.id
        await db.flush()
    await _topic(db, c)
    return c


async def link_by(db: AsyncSession, user: Users, chat_id: uuid.UUID, b: LinkInput) -> dict:
    c = await one(db, user, chat_id, lock=True)
    if b.contact_id:
        contact = await clients.get_client(db, "contacts", b.contact_id, lock=True)
    elif b.contact:
        points = [Point(kind="phone", value=b.contact.phone)] if b.contact.phone else []
        contact = await clients.create(db, user, "contacts", ContactInput(name=b.contact.name, points=points))
    else:
        raise bad("Виберіть контакт")
    c = await link(db, user, c, contact)
    await db.commit()
    return await view(db, user, c)


async def _waiting_since(db: AsyncSession, c: Chats) -> Optional[datetime]:
    """The first message of the client after the last answer of a person."""
    m = ChatMessages
    answered = select(func.max(m.at)).where(m.chat_id == c.id, m.direction == "out", ~m.auto).scalar_subquery()
    q = select(func.min(m.at)).where(m.chat_id == c.id, m.direction == "in", or_(answered.is_(None), m.at > answered))
    return (await db.execute(q)).scalar_one()


async def unlink(db: AsyncSession, user: Users, chat_id: uuid.UUID, b: UnlinkInput) -> dict:
    """A channel linked by mistake becomes a conversation of its own again."""
    c = await one(db, user, chat_id, lock=True)
    gone = [i for i in c.identities if i.channel == b.channel and i.address == b.address]
    if not gone:
        raise missing("Канал не знайдено")
    if c.contact_id:
        contact = await clients.get_client(db, "contacts", c.contact_id, lock=True)
        before, kept = clients.snapshot(contact), [p for p in clients._points(contact) if (p.kind, p.value.lower()) != (b.channel, b.address.lower())]
        clients._set_points(contact, kept)
        clients.index(contact)
        if diff := clients.changes(before, clients.snapshot(contact)):
            clients.log(db, user, contact.id, "Відвʼязано канал", diff)
    if len(gone) == len(c.identities):
        c.contact_id = c.order_number = None
    else:
        ids, waited = [i.id for i in gone], c.waiting_since is not None
        out = Chats(id=uuid.uuid4())
        db.add(out)
        await db.flush()
        for model, column in ((ChatMessages, ChatMessages.identity_id), (ChatIdentities, ChatIdentities.id)):
            await db.execute(update(model).where(column.in_(ids)).values(chat_id=out.id).execution_options(synchronize_session=False))
        for r in (await db.execute(select(ChatReads).where(ChatReads.room == str(c.id)))).scalars().all():
            db.add(ChatReads(user_id=r.user_id, room=str(out.id), at=r.at))
        for x in (c, out):
            last = select(func.max(ChatMessages.at)).where(ChatMessages.chat_id == x.id, ChatMessages.direction != "system")
            x.last_at = (await db.execute(last)).scalar_one()
            x.waiting_since = await _waiting_since(db, x) if waited else None
        await db.flush()
        await db.refresh(c, ["identities"])
        await db.refresh(out, ["identities"])
        c = out
    await db.commit()
    return await view(db, user, c)


async def merged(db: AsyncSession, keep_id: uuid.UUID, drop_id: uuid.UUID) -> None:
    """Contacts are merged in «Клієнти»: their conversations follow. Without commit."""
    q = select(Chats).where(Chats.contact_id.in_([keep_id, drop_id])).order_by(Chats.id).with_for_update(of=Chats)
    found = {c.contact_id: c for c in (await db.execute(q)).scalars()}
    if drop := found.get(drop_id):
        if keep := found.get(keep_id):
            await join(db, keep, drop)
        else:
            drop.contact_id = keep_id


async def contacts_to_write(db: AsyncSession, user: Users, q: str) -> list[dict]:
    await may_reply(db, user)
    found = await clients.portion(db, "contacts", clients.matches("contacts", q), 0, 6)
    if re.fullmatch(r"[wo]-\d+", q.strip().lower()):
        by_order = select(Contacts).join(Orders, Orders.contact_id == Contacts.id).where(Orders.number == q.strip().upper())
        found = [*(await db.execute(by_order)).scalars(), *found][:6]
    info = await _contacts(db, (c.id for c in found))
    return [info[i] for i in dict.fromkeys(c.id for c in found)]


# ---------------------------------------------------------------- where a client can be written to

async def chat_of(db: AsyncSession, contact_id: Optional[uuid.UUID]) -> Optional[Chats]:
    return (await db.execute(select(Chats).where(Chats.contact_id == contact_id))).scalar_one_or_none() if contact_id else None


async def reach(db: AsyncSession, contact: Contacts) -> list[dict]:
    """ReachView of every channel."""
    c = await chat_of(db, contact.id)
    on, off = await channels_on(db), await channels.off_numbers(db)
    m = ChatMessages
    last: dict[str, datetime] = {}
    if c:
        q = select(m.channel, func.max(m.at)).where(m.chat_id == c.id, m.direction != "system", ~m.auto).group_by(m.channel)
        last = dict((await db.execute(q)).tuples().all())
    out = []
    for ch in CHANNELS:
        i = channels.best(c.identities, ch) if c else None
        address = i.address if i else next((p.value for p in contact.points if p.kind == ch), "")
        reply = channels.reply_of(ch, i, on, off) if address or ch != "email" else channels.state("closed", reason="neverWrote")
        out.append({"channel": ch, "address": address, "reply": reply, "lastAt": aware(last[ch]) if ch in last else None})
    return out


async def identity_for(db: AsyncSession, contact: Contacts, channel: str) -> tuple[Chats, ChatIdentities]:
    """The person in the channel; a mailbox from the card starts a conversation. Without commit."""
    c = await chat_of(db, contact.id)
    if c and (i := channels.best(c.identities, channel)):
        return c, i
    address = next((p.value for p in contact.points if p.kind == channel), "") if channel == "email" else ""
    if not address:
        raise bad("Клієнт ще не писав у цей канал" if channel != "email" else "У клієнта немає e-mail")
    # they have written, but nobody has linked them to the card yet
    q = select(ChatIdentities).where(ChatIdentities.channel == channel, ChatIdentities.external_id == address.lower())
    if known := (await db.execute(q)).scalar_one_or_none():
        other = await db.get(Chats, known.chat_id)
        if other.contact_id:
            raise conflict("Ця адреса привʼязана до розмови іншого клієнта")
        return await link(db, None, other, contact), known
    if not c:
        c = Chats(id=uuid.uuid4(), contact_id=contact.id, identities=[])
        db.add(c)
        await _topic(db, c)
    i = ChatIdentities(id=uuid.uuid4(), channel=channel, external_id=address.lower(), address=address, name=contact.name, thread={})
    c.identities.append(i)
    await db.flush()
    return c, i


# ---------------------------------------------------------------- writing

async def send(
    db: AsyncSession, c: Chats, i: ChatIdentities, text: str, *, author: Optional[Users] = None, file: Optional[StoredFiles] = None,
    auto: bool = False, confirm: bool = False, order_number: Optional[str] = None, subject: str = "",
) -> ChatMessages:
    """Commits. The message is written down before it goes, so a broken connection never hides that it may have gone.

    Raises NotSent: nothing has gone and nothing is left in the conversation. A message of state «unknown» is not
    repeated by itself: the client could get it twice.
    """
    m = ChatMessages(
        id=uuid.uuid4(), chat_id=c.id, identity_id=i.id, channel=i.channel, direction="out", text=text, at=utcnow(),
        author_id=author.id if author else None, author=full_name(author) if author else None, auto=auto, confirm=confirm,
        order_number=order_number if auto else order_number or c.order_number, file=file_out(file) if file else None, state="sending",
    )
    db.add(m)
    await db.commit()
    try:
        gone = await channels.deliver(db, i, text, file, subject, auto)
    except NotSent:
        await db.execute(delete(ChatMessages).where(ChatMessages.id == m.id))
        await db.commit()
        raise
    except Unknown:
        m.state = "unknown"
    except Exception:
        # a mistake of the program: nobody knows how far it went
        m.state = "unknown"
        await _sent(db, m)
        raise
    else:
        m.state, m.external_id = "sent", gone
        if i.channel == "email" and subject:
            i.thread = {"subject": subject, "ids": [gone]}
        elif i.channel == "email":
            i.thread = {**i.thread, "ids": [*i.thread.get("ids", []), gone][-10:]}
    await _sent(db, m)
    return m


async def _sent(db: AsyncSession, m: ChatMessages) -> None:
    # two conversations may have been joined while the message was going
    chat_id = (await db.execute(select(ChatIdentities.chat_id).where(ChatIdentities.id == m.identity_id))).scalar_one()
    at = aware(m.at)
    values: dict[Any, Any] = {Chats.last_at: case((or_(Chats.last_at.is_(None), Chats.last_at < at), at), else_=Chats.last_at)}
    if not m.auto:
        # what the client has written since is not answered yet
        values[Chats.waiting_since] = case((Chats.waiting_since <= at, None), else_=Chats.waiting_since)
    await db.execute(update(Chats).where(Chats.id == chat_id).values(values).execution_options(synchronize_session=False))
    await db.commit()


async def _write(db: AsyncSession, user: Users, c: Chats, i: ChatIdentities, b: Outgoing) -> dict:
    r = channels.reply_of(b.channel, i, await channels_on(db), await channels.off_numbers(db))
    if r["mode"] != "free":
        raise bad("Канал зараз не приймає повідомлень")
    file = await stored_file(db, b.file.id) if b.file else None
    if not b.text and not file:
        raise bad("Повідомлення порожнє")
    chat_id = c.id
    try:
        await send(db, c, i, b.text, author=user, file=file)
    except NotSent as e:
        raise bad(str(e))
    await mark_read(db, user, str(chat_id))
    await db.commit()
    return await fresh_view(db, user, i)


async def fresh_view(db: AsyncSession, user: Users, i: ChatIdentities) -> dict:
    await db.refresh(i)
    return await view(db, user, await db.get(Chats, i.chat_id, populate_existing=True))


async def answer(db: AsyncSession, user: Users, chat_id: uuid.UUID, b: Outgoing) -> dict:
    c = await one(db, user, chat_id)
    i = channels.best(c.identities, b.channel)
    if not i:
        raise bad("Канал не привʼязано до клієнта")
    return await _write(db, user, c, i, b)


async def start(db: AsyncSession, user: Users, b: StartInput) -> dict:
    """«Написати клієнту»."""
    await may_reply(db, user)
    contact = await clients.get_client(db, "contacts", b.contact_id, lock=True)
    c, i = await identity_for(db, contact, b.channel)
    return await _write(db, user, c, i, b)


async def change(db: AsyncSession, user: Users, chat_id: uuid.UUID, b: ChatPatch) -> dict:
    c = await one(db, user, chat_id, lock=True)
    sent = b.model_fields_set
    if "order_number" in sent:
        if b.order_number and b.order_number not in {o.number for o in await open_orders(db, c.contact_id)}:
            raise bad("Це замовлення іншого клієнта")
        c.order_number = b.order_number or None
    if b.assignee_id:
        if not await db.get(Employees, b.assignee_id):
            raise bad("Працівника не знайдено")
        c.assignee_id = b.assignee_id
    if b.settled:
        c.waiting_since = None
    await db.commit()
    return await view(db, user, c)


# ---------------------------------------------------------------- what comes from the channels

@dataclass
class Incoming:
    channel: str
    # the person in the service, see ChatIdentities.external_id
    external_id: str
    address: str
    message_id: str
    text: str
    at: datetime
    name: str = ""
    # out — the owner has answered from the phone; system — the person has only opened the bot
    direction: str = "in"
    file: Optional[StoredFiles] = None
    phone: Optional[str] = None
    # e-mail: {subject, ids}
    thread: dict = field(default_factory=dict)
    # an answer of a robot: it is shown, but nobody has to answer
    automatic: bool = False


async def _identity(db: AsyncSession, x: Incoming) -> Optional[ChatIdentities]:
    q = select(ChatIdentities).where(ChatIdentities.channel == x.channel)
    found = (await db.execute(q.where(ChatIdentities.external_id == x.external_id))).scalar_one_or_none()
    if found or x.channel != "telegram" or ":" not in x.external_id:
        return found
    # the bot was connected to the number once more: the same person, another connection
    chat = x.external_id.rsplit(":", 1)[1]
    found = (await db.execute(q.where(ChatIdentities.external_id.endswith(f":{chat}")).limit(1))).scalar_one_or_none()
    if found:
        found.external_id = x.external_id
    return found


async def _same_person(db: AsyncSession, x: Incoming) -> Optional[Chats]:
    """Telegram: who writes to the bot and to the number is one person."""
    if x.channel != "telegram":
        return None
    chat = x.external_id.rsplit(":", 1)[-1]
    q = select(ChatIdentities.chat_id).where(ChatIdentities.channel == "telegram")
    q = q.where(or_(ChatIdentities.external_id == chat, ChatIdentities.external_id.endswith(f":{chat}"))).limit(1)
    chat_id = (await db.execute(q)).scalar_one_or_none()
    return await db.get(Chats, chat_id) if chat_id else None


async def knows(db: AsyncSession, x: Incoming) -> bool:
    return await _identity(db, x) is not None


async def receive(db: AsyncSession, x: Incoming) -> Optional[tuple[Chats, ChatIdentities]]:
    """Finds or opens the conversation and links it when exactly one contact fits. The same message comes only once.

    Without commit. Returns the conversation when «we are closed» has to be answered.
    """
    i = await _identity(db, x)
    fresh = i is None
    if i:
        c = (await db.execute(select(Chats).where(Chats.id == i.chat_id).with_for_update(of=Chats))).scalar_one()
        known = select(ChatMessages.id).where(ChatMessages.identity_id == i.id, ChatMessages.external_id == x.message_id)
        if (await db.execute(known)).first():
            return None
        if x.direction == "in":
            i.name = x.name or i.name
        if x.address.startswith("@"):
            i.address = x.address
    else:
        c = await _same_person(db, x)
        if not c:
            c = Chats(id=uuid.uuid4(), identities=[])
            db.add(c)
        i = ChatIdentities(id=uuid.uuid4(), channel=x.channel, external_id=x.external_id, address=x.address, name=x.name, thread={})
        c.identities.append(i)
        await db.flush()
    if x.phone:
        if not i.address.startswith("@"):
            i.address = x.phone
    if x.thread:
        i.thread = x.thread
    await db.flush()
    if not c.contact_id and (fresh or x.phone):
        owners = {o for a in {i.address, x.phone or ""} if a for o in await _owners(db, a)}
        if len(owners) == 1:
            contact = await clients.get_client(db, "contacts", owners.pop(), lock=True)
            c = await link(db, None, c, contact)
    at = min(aware(x.at), utcnow())
    if c.last_at and timedelta(0) <= aware(c.last_at) - at < timedelta(seconds=1):
        # the service counts in whole seconds: the later message stays later
        at = aware(c.last_at) + timedelta(microseconds=1)
    db.add(ChatMessages(
        id=uuid.uuid4(), chat_id=c.id, identity_id=i.id, channel=x.channel, direction=x.direction, text=x.text, at=at,
        author="Відповідь із телефона" if x.direction == "out" else None, external_id=x.message_id, order_number=c.order_number,
        file=file_out(x.file) if x.file else None, state="sent",
    ))
    if x.direction == "system":
        return None
    c.last_at = max(at, aware(c.last_at)) if c.last_at else at
    if x.direction == "out":
        if c.waiting_since and aware(c.waiting_since) <= at:
            c.waiting_since = None
        return None
    i.last_in_at = max(at, aware(i.last_in_at)) if i.last_in_at else at
    if x.automatic:
        return None
    c.waiting_since = min(at, aware(c.waiting_since)) if c.waiting_since else at
    rules = await rules_of(db)
    if not rules.auto.on or utcnow() - at > FRESH or is_open(await hours_of(db), at):
        return None
    # once until somebody answers
    m = ChatMessages
    answered = select(func.max(m.at)).where(m.chat_id == c.id, m.direction == "out", ~m.auto).scalar_subquery()
    told = select(m.id).where(m.chat_id == c.id, m.auto, m.order_number.is_(None), or_(answered.is_(None), m.at > answered)).limit(1)
    return None if (await db.execute(told)).first() else (c, i)


async def say_closed(db: AsyncSession, i: ChatIdentities) -> None:
    c = await db.get(Chats, i.chat_id)
    await send(db, c, i, (await rules_of(db)).auto.text, auto=True)


async def edited(db: AsyncSession, x: Incoming) -> None:
    """The person has corrected what they wrote. Without commit."""
    i = await _identity(db, x)
    if i:
        q = update(ChatMessages).where(ChatMessages.identity_id == i.id, ChatMessages.external_id == x.message_id)
        await db.execute(q.values(text=x.text))


async def forget_sending(db: AsyncSession) -> None:
    """The server went down in the middle of a message: it may have gone."""
    old = utcnow() - timedelta(minutes=10)
    q = update(ChatMessages).where(ChatMessages.state == "sending", ChatMessages.at < old).values(state="unknown")
    await db.execute(q)
    await db.commit()


async def incoming(db: AsyncSession, user: Users) -> list[dict]:
    """For the pop-ups: conversations with something new."""
    found = (await listed(db, user, "all", None, ""))["items"]
    out = []
    for r in [r for r in found if r["unread"]][:20]:
        # what the client wrote: an automatic message of ours after it is no news
        q = select(ChatMessages).where(ChatMessages.chat_id == r["id"], ChatMessages.direction == "in").order_by(ChatMessages.at.desc()).limit(1)
        m = (await db.execute(q)).scalar_one()
        sub = " · ".join(x for x in (r["company"], r["orderNumber"]) if x) or r["address"]
        text = m.text or (m.file or {}).get("name", "")
        out.append({"key": f"{r['id']}:{aware(m.at).isoformat()}", "tab": "clients", "id": r["id"], "title": r["name"], "text": text, "sub": sub})
    return out


async def clients_waiting(db: AsyncSession, channel: str) -> int:
    """For the switch of the channel in «Модулі»."""
    q = select(func.count()).select_from(Chats).where(Chats.waiting_since.is_not(None), Chats.identities.any(ChatIdentities.channel == channel))
    return (await db.execute(q)).scalar_one()
