"""Internal conversations: everybody, the workshop, groups, two people; the one about an order is its comments."""
import uuid
from datetime import datetime
from typing import Any, Iterable

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.chat import ChatReads, ChatRooms, RoomMessages
from src.models.order import OrderComments, Orders
from src.models.user import Users
from src.schemas.chat import RoomInput, RoomSay
from src.services import bell
from src.services.access import aware, full_name, role_of, utcnow
from src.services.chat_settings import people
from src.services.files import file_out, stored_file
from src.services.order_base import ROLE_TITLE, find_order
from src.services.production import executors_of
from src.services.staff import bad, missing

NOT_FOUND = "Розмову не знайдено"
ORDER = "order:"
SHOWN_ORDERS, SHOWN_MESSAGES = 100, 500
SEEDS = (("all", "Загальний"), ("shop", "Цех"))


async def seed_rooms(db: AsyncSession) -> None:
    for i, title in SEEDS:
        if not await db.get(ChatRooms, i):
            db.add(ChatRooms(id=i, kind="group", title=title))
    await db.commit()


async def baseline(db: AsyncSession, user: Users) -> datetime:
    """What was before the person, or before «Чати» on the server, is not new."""
    start = (await db.execute(select(ChatRooms.created_at).where(ChatRooms.id == "all"))).scalar_one_or_none()
    return max(aware(x) for x in (user.created_at, start) if x)


async def mark_read(db: AsyncSession, user: Users, room: str) -> None:
    """Without commit."""
    row = await db.get(ChatReads, (user.id, room))
    if row:
        row.at = utcnow()
    else:
        db.add(ChatReads(user_id=user.id, room=room, at=utcnow()))


# ---------------------------------------------------------------- the list

async def _rooms(db: AsyncSession, user: Users) -> list[ChatRooms]:
    found = (await db.execute(select(ChatRooms).order_by(ChatRooms.created_at))).scalars()
    return [r for r in found if r.member_ids is None or str(user.id) in r.member_ids]


async def _room(db: AsyncSession, user: Users, room_id: str) -> ChatRooms:
    r = await db.get(ChatRooms, room_id)
    if not r or (r.member_ids is not None and str(user.id) not in r.member_ids):
        raise missing(NOT_FOUND)
    return r


def _title(r: ChatRooms, user: Users, names: dict[str, str]) -> str:
    if r.kind != "direct":
        return r.title
    return names.get(next((i for i in r.member_ids or [] if i != str(user.id)), ""), "Колишній працівник")


def _row(user: Users, said: list[Any], since: datetime, **x: Any) -> dict:
    """`said` — messages of people, the oldest first."""
    last = said[-1] if said else None
    who = "Ви" if last and last.author_id == user.id else (last.author.split(" ")[0] if last else "")
    fresh = [m for m in said if m.author_id != user.id and aware(m.at) > since]
    text = f"{who}: {last.text or (last.file or {}).get('name', '')}" if last else ""
    return {
        **x, "lastText": text, "lastAt": aware(last.at).isoformat() if last else "", "unread": len(fresh),
        "mentioned": any(bell.mentions(m.text, user) for m in said),
    }


async def _order_rooms(db: AsyncSession, user: Users, since: Any) -> list[dict]:
    """An order is here only when a person wrote in it and it concerns me: events alone do not open a conversation."""
    c = OrderComments
    talk = (
        select(c.order_id.label("order"), func.max(c.at).label("last")).where(~c.system).group_by(c.order_id)
        .order_by(func.max(c.at).desc()).limit(SHOWN_ORDERS if role_of(user) == "admin" else SHOWN_ORDERS * 5).subquery()
    )
    orders = {o.id: o for o in (await db.execute(select(Orders).join(talk, talk.c.order == Orders.id).order_by(talk.c.last.desc()))).scalars()}
    if not orders:
        return []
    said: dict[uuid.UUID, list[OrderComments]] = {}
    for m in (await db.execute(select(c).where(c.order_id.in_(orders), ~c.system).order_by(c.at))).scalars():
        said.setdefault(m.order_id, []).append(m)
    makers = await executors_of(db, orders.values()) if role_of(user) != "admin" else {}

    def mine(o: Orders) -> bool:
        return (
            role_of(user) == "admin" or o.manager_id == user.id or user.id in makers.get(o.id, {})
            or any(m.author_id == user.id or bell.mentions(m.text, user) for m in said[o.id])
        )

    return [
        _row(user, said[o.id], since(ORDER + o.number), id=ORDER + o.number, kind="order", title=o.number, sub=o.payer_name or o.contact_name,
             orderNumber=o.number)
        for o in [o for o in orders.values() if mine(o)][:SHOWN_ORDERS]
    ]


async def rows(db: AsyncSession, user: Users) -> list[dict]:
    start = await baseline(db, user)
    reads = {r.room: aware(r.at) for r in (await db.execute(select(ChatReads).where(ChatReads.user_id == user.id))).scalars()}
    since = lambda room: reads.get(room, start)  # noqa: E731
    rooms = await _rooms(db, user)
    names = {str(u.id): full_name(u) for u in (await db.execute(select(Users).where(Users.id.in_(_members(rooms))))).scalars()}
    out = await _order_rooms(db, user, since)
    said = await _said(db, [r.id for r in rooms])
    out += [
        _row(user, said.get(r.id, []), since(r.id), id=r.id, kind=r.kind, title=_title(r, user, names), sub=None, orderNumber=None)
        for r in rooms
    ]
    return sorted(out, key=lambda r: r["lastAt"], reverse=True)


def _members(rooms: Iterable[ChatRooms]) -> list[uuid.UUID]:
    return [uuid.UUID(i) for r in rooms if r.kind == "direct" for i in r.member_ids or []]


async def _said(db: AsyncSession, ids: list[str]) -> dict[str, list[RoomMessages]]:
    m = RoomMessages
    n = func.row_number().over(partition_by=m.room_id, order_by=m.at.desc()).label("n")
    newest = select(m.id, n).where(m.room_id.in_(ids)).subquery()
    out: dict[str, list[RoomMessages]] = {}
    for x in (await db.execute(select(m).join(newest, newest.c.id == m.id).where(newest.c.n <= SHOWN_MESSAGES).order_by(m.at))).scalars():
        out.setdefault(x.room_id, []).append(x)
    return out


async def listed(db: AsyncSession, user: Users, tab: str, q: str) -> list[dict]:
    q = q.strip().lower()
    keep = {"mentions": lambda r: r["mentioned"], "orders": lambda r: r["kind"] == "order", "people": lambda r: r["kind"] != "order"}
    found = filter(keep.get(tab, lambda r: True), await rows(db, user))
    return [r for r in found if not q or any(q in (r[k] or "").lower() for k in ("title", "sub", "lastText"))]


async def incoming(db: AsyncSession, user: Users) -> list[dict]:
    return [
        {"key": f"{r['id']}:{r['lastAt']}", "tab": "internal", "id": r["id"], "title": r["title"], "text": r["lastText"], "sub": r["sub"] or "Внутрішні"}
        for r in await rows(db, user) if r["unread"]
    ][:20]


# ---------------------------------------------------------------- one conversation

def _out(m: Any, system: bool = False) -> dict:
    out = {"id": m.id, "kind": "system" if system else "message", "author": m.author, "role": m.role or None, "text": m.text, "at": aware(m.at)}
    return {**out, "file": m.file} if m.file else out


async def messages(db: AsyncSession, user: Users, room_id: str) -> dict:
    if room_id.startswith(ORDER):
        o = await find_order(db, room_id.removeprefix(ORDER))
        q = select(OrderComments).where(OrderComments.order_id == o.id).order_by(OrderComments.at)
        return {"title": o.number, "messages": [_out(c, c.system) for c in (await db.execute(q)).scalars()]}
    r = await _room(db, user, room_id)
    names = {str(u.id): full_name(u) for u in (await db.execute(select(Users).where(Users.id.in_(_members([r]))))).scalars()}
    return {"title": _title(r, user, names), "messages": [_out(m) for m in (await _said(db, [r.id])).get(r.id, [])]}


async def say(db: AsyncSession, user: Users, room_id: str, b: RoomSay) -> dict:
    if not b.text and not b.file:
        raise bad("Повідомлення порожнє")
    r = await _room(db, user, room_id)
    file = await stored_file(db, b.file.id) if b.file else None
    m = RoomMessages(
        id=uuid.uuid4(), room_id=r.id, author_id=user.id, author=full_name(user), role=ROLE_TITLE.get(role_of(user), ""), text=b.text,
        file=file_out(file) if file else None, at=utcnow(),
    )
    db.add(m)
    await mark_read(db, user, r.id)
    await bell.mentioned(db, user, b.text, room=r.id, member_ids=r.member_ids)
    await db.commit()
    return _out(m)


async def read(db: AsyncSession, user: Users, room_id: str) -> None:
    if room_id.startswith(ORDER):
        number = (await find_order(db, room_id.removeprefix(ORDER))).number
        await bell.read(db, user, order=number)
        room_id = ORDER + number
    else:
        await _room(db, user, room_id)
        await bell.read(db, user, room=room_id)
    await mark_read(db, user, room_id)
    await db.commit()


async def create(db: AsyncSession, user: Users, b: RoomInput) -> tuple[str, bool]:
    """The id and whether it is new: two people have one conversation."""
    known = {u.id for u in await people(db)}
    ids = list(dict.fromkeys([user.id, *b.member_ids]))
    if len(ids) < 2 or not set(ids[1:]) <= known:
        raise bad("Виберіть колегу")
    if len(ids) > 2 and not b.title:
        raise bad("Назвіть групу")
    members = [str(i) for i in ids]
    if len(ids) == 2:
        for r in await _rooms(db, user):
            if r.kind == "direct" and set(r.member_ids or []) == set(members):
                return r.id, False
    r = ChatRooms(id=str(uuid.uuid4()), kind="group" if len(ids) > 2 else "direct", title=b.title if len(ids) > 2 else "", member_ids=members)
    db.add(r)
    await db.commit()
    return r.id, True
