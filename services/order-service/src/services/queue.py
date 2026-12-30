"""Puts automatic messages and offers to print into the queue; what happens to them next is in outbox.py.

Apart from it, because the orders and the money call this module and outbox.py needs both.
"""
from typing import Any, Optional

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.chat import Outbox
from src.models.order import IssuedForms, Orders
from src.services import modules
from src.services.access import utcnow
from src.services.chat_settings import channels_on
from src.services.order_states import QUOTES, stage
from src.services.panel import message_settings

GONE = ("sending", "sent")
DOCS = ("invoice", "waybill")


def event_of(o: Orders) -> Optional[str]:
    """What the new state tells the client; «paid» comes with the money (start_paid)."""
    if o.status in ("shipped", "canceled"):
        return o.status
    return ("readyPickup" if o.delivery["type"] == "pickup" else "readyDelivery") if o.status == "done" else None


async def drop(db: AsyncSession, o: Orders, event: str) -> None:
    """Without commit."""
    await db.execute(delete(Outbox).where(Outbox.order_id == o.id, Outbox.event == event, Outbox.state.not_in(GONE)))


async def _put(db: AsyncSession, user: Any, o: Orders, event: str, state: str, channel: str = "") -> None:
    await drop(db, o, event)
    db.add(Outbox(order_id=o.id, event=event, user_id=user.id, state=state, channel=channel, at=utcnow()))


async def message(db: AsyncSession, user: Any, o: Orders, event: Optional[str]) -> None:
    """Without commit. Nothing is written down while no channel is on: the shop has not started to write to clients."""
    # a payment of a super-order is about all its orders, not about this one
    if not event or o.reprint or (event == "paid" and o.super_order):
        return
    s = await message_settings(db)
    mode = next(t.mode for t in s.templates if t.event == event)
    # SMS may be on only for the codes of the sign-in
    if mode == "auto" and (await channels_on(db) or ("sms" in (s.first, s.spare) and await modules.is_on(db, "sms"))):
        await _put(db, user, o, event, "new")


async def documents(db: AsyncSession, user: Any, o: Orders, before: str = "calculation") -> None:
    """The invoice of a new order, the waybill of a ready one are offered for printing, once. Without commit."""
    if o.payment_method != "bank" or o.super_order or o.reprint or o.total <= 0:
        return
    if not o.manager_id or stage(o.status) < stage("pending"):
        return
    kinds = [k for k, now in (("invoice", before in QUOTES), ("waybill", stage(before) < stage("done") <= stage(o.status))) if now]
    for kind in kinds:
        made = select(IssuedForms.id).where(IssuedForms.order_id == o.id, IssuedForms.kind == kind).limit(1)
        if not (await db.execute(made)).first():
            await _put(db, user, o, kind, "print", "print")
