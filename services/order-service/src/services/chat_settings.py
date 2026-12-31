"""Rules of «Чати»: who sees what, who answers, what rings the bell. The channels and the AI are in modules.py."""
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.module import ModuleKeys, Modules
from src.models.staff import Employees
from src.models.user import Users
from src.schemas.chat import ChannelOut, ChatRules, ChatSettings, RoleAccess, RulesChange
from src.services import modules, panel
from src.services.access import STAFF_ROLES, aware, role_of, roles_of
from src.services.rights import has_right
from src.services.staff import KYIV, all_branches, bad

CHANNELS = ("telegram", "whatsapp", "viber", "instagram", "email")
# the rest wait for decisions: a partner of Meta for WhatsApp, a paid contract for Viber, a business account of Instagram
SUPPORTED = ("telegram", "email")


def _on(*roles: str) -> dict[str, bool]:
    return {r: r in roles for r in STAFF_ROLES}


_CLOSED = {"clients": "none", "scope": "all", "first": "internal"}
_OPEN = {"clients": "reply", "scope": "all", "first": "clients"}
DEFAULT: dict[str, Any] = {
    "access": {"admin": _OPEN, "manager": _OPEN, "prepress": _CLOSED, "postpress": _CLOSED},
    "byOrder": True,
    "defaultAssigneeId": "",
    "slaMinutes": 15,
    "events": {
        **{e: _on("admin", "manager") for e in ("client_message", "waiting", "payment_error", "unknown_payment", "breakdown")},
        "preflight": _on("admin", "manager", "prepress"),
        **{e: _on(*STAFF_ROLES) for e in ("mention", "colleague_message", "assigned", "status", "urgent")},
        "module": _on("admin"),
        "new_order": _on(),
    },
    # nothing goes to clients by itself until the admin says so
    "auto": {"on": False, "text": "Дякуємо за повідомлення! Зараз не робочий час, відповімо, щойно відкриємося."},
    "templates": [
        {"id": "tpl-ready", "name": "Замовлення готове", "text": "Добрий день, {client}! Замовлення {order} готове. Забрати можна {ready}."},
        {"id": "tpl-pay", "name": "Чекаємо на оплату", "text": "{client}, замовлення {order} на {sum} чекає на оплату."},
        {"id": "tpl-layout", "name": "Потрібен інший макет", "text": "Макет до замовлення {order} має низьку якість. Надішліть, будь ласка, інший файл."},
    ],
}


async def rules_of(db: AsyncSession) -> ChatRules:
    saved = await panel._saved(db, "chats") or {}
    events = {k: {**v, **saved.get("events", {}).get(k, {})} for k, v in DEFAULT["events"].items()}
    return ChatRules(**{**DEFAULT, **saved, "events": events})


async def channels_of(db: AsyncSession) -> list[ChannelOut]:
    rows = {m.id: m for m in (await db.execute(select(Modules).where(Modules.id.in_(CHANNELS)))).scalars()}
    keyed = set((await db.execute(select(ModuleKeys.module_id).where(ModuleKeys.module_id.in_(CHANNELS)))).scalars())
    out = []
    for c in CHANNELS:
        row, has = rows.get(c), c in keyed
        s = row.settings if row else {}
        out.append(ChannelOut(
            channel=c, account=s.get("account", ""), connected=has, enabled=has and row is not None and row.enabled,
            checked_at=row.checked_at and aware(row.checked_at) if has and row else None, supported=c in SUPPORTED,
            imap=s.get("imap", ""), smtp=s.get("smtp", ""),
        ))
    return out


async def channels_on(db: AsyncSession) -> set[str]:
    return {c.channel for c in await channels_of(db) if c.connected and c.enabled}


async def settings_of(db: AsyncSession) -> ChatSettings:
    ai = await modules.ai_settings(db)
    return ChatSettings(**(await rules_of(db)).model_dump(by_alias=True), channels=await channels_of(db), ai=ai)


async def save(db: AsyncSession, b: RulesChange) -> ChatSettings:
    if b.sla_minutes is not None and not 1 <= b.sla_minutes <= 1440:
        raise bad("Час нагадування: від 1 до 1 440 хв")
    if any(not t.name.strip() or not t.text.strip() for t in b.templates or []):
        raise bad("Заповніть назву й текст відповіді")
    if b.auto and b.auto.on and not b.auto.text.strip():
        raise bad("Напишіть текст автовідповіді")
    for part in (b.access, *(b.events or {}).values()):
        if part is not None and set(part) != set(STAFF_ROLES):
            raise bad("Налаштування чатів неповні: оновіть сторінку")
    if b.default_assignee_id:
        try:
            known = await db.get(Employees, uuid.UUID(b.default_assignee_id))
        except ValueError:
            known = None
        if not known:
            raise bad("Працівника не знайдено")
    if b.ai:
        await modules.save_ai(db, b.ai)
    change = b.model_dump(by_alias=True, exclude_none=True, exclude={"ai"})
    if change:
        now = (await rules_of(db)).model_dump(by_alias=True)
        await panel._save(db, "chats", {**now, **change, "events": {**now["events"], **change.get("events", {})}})
    return await settings_of(db)


async def access_of(db: AsyncSession, user: Users) -> RoleAccess:
    if role_of(user) not in STAFF_ROLES or not await has_right(db, user, "chats"):
        return RoleAccess(**_CLOSED)
    rules = (await rules_of(db)).access
    # several rights: the widest of them; a right without the chats of clients says nothing about whose chats are seen
    mine = sorted((rules[r] for r in roles_of(user)), key=lambda a: ("reply", "read", "none").index(a.clients))
    everybody = any(a.scope == "all" for a in mine if a.clients != "none")
    return mine[0].model_copy(update={"scope": "all"}) if everybody else mine[0]


async def people(db: AsyncSession) -> list[Users]:
    """Everybody who may sign in, with the role."""
    q = select(Users).join(Employees, Employees.id == Users.id).where(Users.is_active).order_by(Users.name, Users.id)
    return list((await db.execute(q)).scalars())


# ---------------------------------------------------------------- working hours

async def hours_of(db: AsyncSession) -> dict[str, Any]:
    """Clients are answered by the hours of the first branch that has a workshop."""
    branches = await all_branches(db)
    return next((b for b in branches if b.workshop), branches[0]).hours


def is_open(hours: dict[str, Any], at: datetime) -> bool:
    t = aware(at).astimezone(KYIV)
    return t.isoweekday() in hours["days"] and hours["start"] <= t.strftime("%H:%M") < hours["end"]


def work_minutes(hours: dict[str, Any], since: datetime, till: datetime) -> int:
    """Minutes of the working day between two moments: nobody is late at night."""
    a, b = aware(since).astimezone(KYIV), aware(till).astimezone(KYIV)
    # a wait of months is late anyway
    a = max(a, b - timedelta(days=60))
    total, day = 0.0, a.date()
    while day <= b.date():
        if day.isoweekday() in hours["days"]:
            start, end = (datetime.fromisoformat(f"{day}T{hours[k]}").replace(tzinfo=KYIV) for k in ("start", "end"))
            total += max(0.0, min(b.timestamp(), end.timestamp()) - max(a.timestamp(), start.timestamp()))
        day += timedelta(days=1)
    return int(total // 60)
