"""Automatic messages wait here 30 seconds before they go: a person may cancel or hold them.

The queue is in the base, so it goes on with nobody online and after a restart. A message whose sending was broken by a
restart is not sent again: nobody knows whether the client has it.
"""
import asyncio
import logging
import re
import uuid
from datetime import timedelta
from typing import Any, Optional

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.chat import Outbox
from src.models.client import Contacts
from src.models.order import Orders
from src.models.user import Users
from src.services import order_docs, order_messages
from src.services.access import SYSTEM, aware, utcnow
from src.services.channels import LABEL
from src.services.order_base import day_text, log, money_text, sees_prices
from src.services.order_states import stage
from src.services.panel import EVENTS, message_settings
from src.services.queue import DOCS, event_of
from src.services.staff import KYIV
from src.services.telegram import NotSent

logger = logging.getLogger(__name__)
HOLD = timedelta(seconds=30)
# how long a sent one is still shown
SHOWN = timedelta(seconds=8)
LOST = timedelta(minutes=10)
# an offer to print nobody has taken
OFFERED = timedelta(days=3)
AT_ONCE = 5


def _what(event: str, channel: str) -> str:
    return f"«{EVENTS[event][0]}» · {LABEL[channel]}"


async def _quiet(db: AsyncSession) -> bool:
    """Automatic messages go only in the hours of «Повідомлення»."""
    s = await message_settings(db)
    return not s.from_ <= utcnow().astimezone(KYIV).strftime("%H:%M") < s.till


def _elsewhere(o: Orders, event: str) -> bool:
    """The order has moved on: the message is not true any more."""
    if event in DOCS:
        return not order_docs.has_docs(o) or (event == "waybill" and stage(o.status) < stage("done"))
    if event == "paid":
        return o.payment_status != "paid" or not stage("paid") <= stage(o.status) < stage("done")
    return event_of(o) != event


async def _cause(db: AsyncSession, q: Outbox) -> Any:
    return (await db.get(Users, q.user_id) if q.user_id else None) or SYSTEM


async def _give_up(db: AsyncSession, q: Outbox, o: Orders, why: str) -> None:
    log(db, o, await _cause(db, q), "comments", f"Повідомлення «{EVENTS[q.event][0]}» не надіслано: {why}")
    await db.delete(q)


def _missing(text: str) -> Optional[str]:
    m = re.search(r"\{([^{}]*)\}", text)
    return f"немає значення {{{m[1]}}}" if m else None


async def _begin(db: AsyncSession, q: Outbox, o: Orders) -> None:
    """Chooses the channel and starts the 30 seconds."""
    contact = await db.get(Contacts, o.contact_id) if o.contact_id else None
    to = await order_messages.channels_for(db, contact)
    if not to.auto:
        return await _give_up(db, q, o, "у клієнта немає каналу звʼязку")
    if why := _missing((await order_messages.text_for(db, o, q.event))["text"]):
        return await _give_up(db, q, o, why)
    q.channel, q.at, q.state = to.auto, utcnow() + HOLD, "count"
    if await _quiet(db):
        q.state = "morning"
        from_ = (await message_settings(db)).from_
        log(db, o, await _cause(db, q), "comments", f"Повідомлення клієнту чекає до {from_}: {_what(q.event, q.channel)}")


async def settle(db: AsyncSession) -> list[uuid.UUID]:
    """Moves the queue on; returns what has to go now, already marked, so nobody else takes or cancels it. Commits."""
    now, due = utcnow(), []
    rows = list((await db.execute(select(Outbox).order_by(Outbox.at).with_for_update(skip_locked=True))).scalars())
    if not rows:
        return []
    found = await db.execute(select(Orders).where(Orders.id.in_({q.order_id for q in rows})).execution_options(populate_existing=True))
    orders = {o.id: o for o in found.scalars()}
    quiet = await _quiet(db)
    for q in rows:
        o, at = orders[q.order_id], aware(q.at)
        if q.state == "sent":
            if now - at > SHOWN:
                await db.delete(q)
        elif q.state == "sending":
            if now - at > LOST:
                text = f"{order_messages.UNKNOWN}: {_what(q.event, q.channel)}"
                log(db, o, await _cause(db, q), "comments", text)
                await db.delete(q)
        elif q.state == "print":
            if _elsewhere(o, q.event) or now - at > OFFERED:
                await db.delete(q)
        elif _elsewhere(o, q.event):
            await _give_up(db, q, o, "стан змінено")
        elif q.state == "new":
            await _begin(db, q, o)
        elif q.state == "count" and now >= at and quiet:
            q.state = "morning"
        elif (q.state == "count" and now >= at) or (q.state == "morning" and not quiet):
            if len(due) < AT_ONCE:
                q.state, q.at = "sending", now
                due.append(q.id)
    await db.commit()
    return due


async def go(db: AsyncSession, id_: uuid.UUID, by: Optional[Users] = None) -> bool:
    """Sends one that is marked as «sending»."""
    q = await db.get(Outbox, id_, populate_existing=True)
    o = await db.get(Orders, q.order_id, populate_existing=True)
    event, channel, who = q.event, q.channel, by or await _cause(db, q)
    # the text is made at the last moment: the order may have changed
    text = (await order_messages.text_for(db, o, event))["text"]
    try:
        if why := "стан змінено" if _elsewhere(o, event) else _missing(text):
            raise NotSent(why)
        sure = (await order_messages.deliver(db, o, channel, text, f"o{id_.hex}"))[1]
    except NotSent as e:
        await _give_up(db, q, o, str(e))
        await db.commit()
        return False
    said = f"Клієнту надіслано повідомлення {_what(event, channel)}" if sure else f"{order_messages.UNKNOWN}: {_what(event, channel)}"
    log(db, o, who, "comments", said)
    q.state, q.at = "sent", utcnow()
    await db.commit()
    return True


# ---------------------------------------------------------------- the pop-up

async def _mine(db: AsyncSession, user: Users) -> list[tuple[Outbox, Orders]]:
    """What follows the own actions of a person and what is of the orders they answer for."""
    q = select(Outbox, Orders).join(Orders, Orders.id == Outbox.order_id).where(Outbox.state != "new")
    q = q.where((Outbox.user_id == user.id) | (Orders.manager_id == user.id)).order_by(Outbox.at).execution_options(populate_existing=True)
    prices = await sees_prices(db, user)
    return [(x, o) for x, o in (await db.execute(q)).tuples() if prices or x.event not in DOCS]


async def listed(db: AsyncSession, user: Users) -> list[dict]:
    rows = await _mine(db, user)
    if not rows:
        return []
    s, prices = await message_settings(db), await sees_prices(db, user)
    priced = {t.event for t in s.templates if "{sum}" in t.text}
    out = []
    for q, o in rows:
        if q.event in DOCS:
            text = f"№ {o.number} від {day_text(order_docs.doc_date(o, q.event))} · {money_text(o.total)}"
        elif q.state in ("sent", "sending") or (q.event in priced and not prices):
            text = ""
        else:
            text = (await order_messages.text_for(db, o, q.event))["text"]
        left = max(0, int((aware(q.at) - utcnow()).total_seconds() * 1000)) if q.state == "count" else 0
        out.append({
            "id": q.id, "order": o.number, "event": q.event, "channel": q.channel, "client": (q.event in DOCS and o.payer_name) or o.contact_name,
            # it is on its way: nothing can be done with it already
            "text": text, "state": "count" if q.state == "sending" else q.state, "left": left, "from": s.from_,
        })
    return out


async def act(db: AsyncSession, user: Users, ids: list[uuid.UUID], action: str) -> list[str]:
    """Returns the numbers of the orders whose message has already gone."""
    late: list[str] = []
    for q, o in await _mine(db, user):
        if q.id not in ids:
            continue
        number, event, channel, was = o.number, q.event, q.channel, q.state
        # one step in the base: the worker may be taking the same message at this moment
        same = (Outbox.id == q.id, Outbox.state.in_(["count", "paused", "morning", *(["print"] if action == "cancel" else [])]))
        if action == "cancel":
            done = await db.execute(delete(Outbox).where(*same).execution_options(synchronize_session=False))
            if done.rowcount and was != "print":
                log(db, o, user, "comments", f"Повідомлення клієнту скасовано: {_what(event, channel)}")
        elif action == "pause":
            done = await db.execute(update(Outbox).where(*same).values(state="paused").execution_options(synchronize_session=False))
        else:
            mark = update(Outbox).where(*same).values(state="sending", at=utcnow()).execution_options(synchronize_session=False)
            done = await db.execute(mark)
        await db.commit()
        if not done.rowcount:
            if was != "print":
                late.append(number)
        elif action == "send":
            await go(db, q.id, user)
    return late


# ---------------------------------------------------------------- the worker

async def run_once(sessions) -> None:
    async with sessions() as db:
        due = await settle(db)

    async def one(id_: uuid.UUID) -> None:
        try:
            async with sessions() as db:
                await go(db, id_)
        except Exception as e:
            # it stays «sending» and becomes «nobody knows» in ten minutes
            logger.warning("outbox: %s", type(e).__name__)

    await asyncio.gather(*(one(i) for i in due))


async def follow_outbox(sessions, every: float = 1) -> None:
    while True:
        try:
            await run_once(sessions)
        except Exception as e:
            logger.warning("outbox: %s", type(e).__name__)
        await asyncio.sleep(every)
