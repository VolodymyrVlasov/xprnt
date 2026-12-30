"""Channels of «Чати»: connection, keys, what may be sent to a person now, and the sending itself.

A new channel: a branch in `connect`, `ask`, `reply_of` and `deliver`, a reader in chat_worker.py and its name in
chat_settings.SUPPORTED.
"""
import re
import smtplib
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Optional

import httpx
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from src.models.chat import ChatIdentities
from src.models.equipment import StoredFiles
from src.models.module import ModuleKeys, PanelSettings
from src.schemas.chat import ChannelOut, ConnectInput
from src.services import mail, modules, telegram
from src.services.access import aware, email_valid, utcnow
from src.services.chat_settings import CHANNELS, SUPPORTED, channels_of
from src.services.files import path_of
from src.services.order_base import own_companies, short_name
from src.services.staff import all_branches, bad, conflict, missing
from src.services.telegram import NotSent, WrongKey

LABEL = {"telegram": "Telegram", "whatsapp": "WhatsApp", "viber": "Viber", "instagram": "Instagram", "email": "E-mail", "sms": "SMS"}
UNSUPPORTED = "Цей канал програма ще не підтримує"
FILE_LIMIT = {"telegram": telegram.UPLOAD, "email": mail.UPLOAD}


# ---------------------------------------------------------------- where the reading has stopped

async def cursor_of(db: AsyncSession, channel: str, lock: bool = False) -> Optional[dict]:
    """What the worker remembers; `id` changes with every connection, so an old reader never writes into a new one."""
    row = await db.get(PanelSettings, f"channel:{channel}", with_for_update=lock, populate_existing=lock)
    return row.value if row else None


async def keep_cursor(db: AsyncSession, channel: str, value: dict) -> None:
    """Without commit."""
    row = await db.get(PanelSettings, f"channel:{channel}")
    if row:
        row.value = value
    else:
        db.add(PanelSettings(key=f"channel:{channel}", value=value))


async def box_of(db: AsyncSession) -> Optional[mail.Box]:
    key = await modules.secret_of(db, "email")
    s = (await modules._row(db, "email")).settings
    return mail.Box(address=s.get("account", ""), key=key, imap=s.get("imap", ""), smtp=s.get("smtp", "")) if key else None


# ---------------------------------------------------------------- connection

def _host(value: str) -> str:
    if value and not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::\d{2,5})?", value):
        raise bad("Сервер пошти має вигляд imap.example.com:993")
    return value.lower()


async def connect(db: AsyncSession, channel: str, b: ConnectInput) -> ChannelOut:
    if channel not in CHANNELS:
        raise missing("Канал не знайдено")
    if channel not in SUPPORTED:
        raise conflict(UNSUPPORTED)
    # Google shows the password of an application with spaces
    key = re.sub(r"\s", "", b.key) if channel == "telegram" or b.account.lower().endswith("@gmail.com") else b.key
    if not key:
        raise bad("Вкажіть ключ доступу")
    if not key.isascii() or not key.isprintable():
        raise bad("У ключі зайві знаки")
    cursor: dict[str, Any] = {"id": uuid.uuid4().hex}
    if channel == "telegram":
        saved = await _telegram(b, key)
        cursor |= {"offset": 0, "off": []}
    else:
        saved, (validity, following) = await _mailbox(b, key)
        cursor |= {"validity": validity, "next": following}
    row = await modules._row(db, channel)
    row.settings, row.enabled, row.error, row.checked_at = saved, True, None, utcnow()
    await modules.save_secret(db, channel, key)
    await keep_cursor(db, channel, cursor)
    await db.commit()
    return await one_known(db, channel)


async def _telegram(b: ConnectInput, key: str) -> dict:
    if not re.fullmatch(r"\d{5,20}:[\w-]{30,60}", key):
        raise bad("Ключ бота має вигляд 123456789:AA…, його дає @BotFather")
    try:
        bot = await telegram.me(key)
        elsewhere = await telegram.webhook(key)
    except WrongKey:
        raise bad("Telegram не приймає ключ бота")
    except (httpx.HTTPError, ValueError):
        raise bad("Telegram не відповідає")
    if elsewhere:
        raise conflict("Повідомлення цього бота вже отримує інша програма. Створіть окремого бота")
    return {"account": b.account or f"@{bot.get('username', '')}"}


async def _mailbox(b: ConnectInput, key: str) -> tuple[dict, tuple[int, int]]:
    address = b.account.lower()
    if not email_valid(address) or not address.isascii():
        raise bad("Вкажіть адресу скриньки")
    imap, smtp = mail.hosts_of(address)
    imap, smtp = _host(b.imap) or imap, _host(b.smtp) or smtp
    if not imap or not smtp:
        raise bad("Вкажіть сервери IMAP і SMTP цієї пошти")
    problem, at = await _try(mail.Box(address=address, key=key, imap=imap, smtp=smtp))
    if problem:
        raise bad(problem)
    return {"account": address, "imap": imap, "smtp": smtp}, at


async def _try(box: mail.Box) -> tuple[Optional[str], tuple[int, int]]:
    try:
        return None, await run_in_threadpool(mail.check, box)
    except WrongKey:
        return "Пошта не приймає пароль. Потрібен пароль для програм, не звичайний", (0, 0)
    except (OSError, ValueError, mail.imaplib.IMAP4.error, smtplib.SMTPException):
        return "Сервер пошти не відповідає", (0, 0)


async def disconnect(db: AsyncSession, channel: str) -> ChannelOut:
    """The conversations stay."""
    if channel not in CHANNELS:
        raise missing("Канал не знайдено")
    key = await db.get(ModuleKeys, (channel, ""))
    if key:
        await db.delete(key)
        row = await modules._row(db, channel)
        row.error = row.checked_at = None
        await keep_cursor(db, channel, {"id": ""})
        await db.commit()
    return await one_known(db, channel)


async def one_known(db: AsyncSession, channel: str) -> ChannelOut:
    if channel not in CHANNELS:
        raise missing("Канал не знайдено")
    return next(c for c in await channels_of(db) if c.channel == channel)


async def ask(db: AsyncSession, channel: str) -> Optional[str]:
    """For the check in «Модулі»: what is wrong; None — it works."""
    if channel == "email":
        box = await box_of(db)
        return (await _try(box))[0] if box else modules.UNREADABLE
    key = await modules.secret_of(db, channel)
    if not key:
        return modules.UNREADABLE
    try:
        await telegram.me(key)
        elsewhere = await telegram.webhook(key)
    except WrongKey:
        return "Telegram не приймає ключ бота"
    return "Повідомлення бота отримує інша програма" if elsewhere else None


# ---------------------------------------------------------------- what may be sent now

def through_number(i: ChatIdentities) -> bool:
    """A person who wrote to the number, not to the bot: the bot answers for the owner."""
    return i.channel == "telegram" and ":" in i.external_id


def state(mode: str, until: Optional[datetime] = None, reason: Optional[str] = None) -> dict:
    return {"mode": mode, "until": until, "reason": reason}


def reply_of(channel: str, i: Optional[ChatIdentities], on: set[str], off_numbers: list[str] = ()) -> dict:
    """ReplyState of admin-v2; `off_numbers` — connections of the bot the owner has switched off in Telegram."""
    if channel not in on:
        return state("closed", reason="channelOff")
    if channel == "email":
        return state("free")
    if not i:
        return state("closed", reason="neverWrote")
    if not through_number(i):
        return state("free")
    if i.external_id.split(":")[0] in off_numbers:
        return state("closed", reason="channelOff")
    until = aware(i.last_in_at) + timedelta(hours=telegram.WINDOW_HOURS) if i.last_in_at else None
    if not until:
        return state("closed", reason="neverWrote")
    return state("free", until) if utcnow() < until else state("closed", reason="expired")


async def off_numbers(db: AsyncSession) -> list[str]:
    return ((await cursor_of(db, "telegram")) or {}).get("off", [])


def best(identities: list[ChatIdentities], channel: str) -> Optional[ChatIdentities]:
    """Where the person wrote last; the bot rather than the number that is closed already."""
    mine = [i for i in identities if i.channel == channel]
    fresh = [i for i in mine if reply_of(channel, i, {channel})["mode"] == "free"]
    return max(fresh or mine, key=lambda i: aware(i.last_in_at or i.created_at), default=None)


# ---------------------------------------------------------------- sending

async def deliver(
    db: AsyncSession, i: ChatIdentities, text: str, file: Optional[StoredFiles] = None, subject: str = "", automatic: bool = False
) -> str:
    """The id of the message in the service. Raises NotSent or Unknown. Call it with nothing locked in the base."""
    path: Optional[Path] = path_of(file.id) if file else None
    if file:
        if not path.exists():
            raise NotSent("Файл не знайдено на сервері")
        if file.size > FILE_LIMIT[i.channel]:
            raise NotSent(f"{LABEL[i.channel]}: файл до {FILE_LIMIT[i.channel] // 1024 // 1024} МБ")
    if i.channel == "telegram":
        key = await modules.secret_of(db, "telegram")
        if not key:
            raise NotSent("Telegram не підключено")
        connection, _, chat = i.external_id.rpartition(":")
        return str(await telegram.send(key, chat, connection or None, text, (file.name, path) if file else None))
    if i.channel == "email":
        box = await box_of(db)
        if not box:
            raise NotSent("Пошту не підключено")
        was = i.thread.get("subject", "")
        title = subject or (was if was.lower().startswith("re:") or not was else f"Re: {was}") or "Ваше замовлення"
        # a letter about an order starts a thread of its own
        answer = [] if subject else i.thread.get("ids", [])
        return await run_in_threadpool(
            mail.send, box, await sender_of(db), i.external_id, title, text, answer, (file.name, file.type, path) if file else None, automatic
        )
    raise NotSent(UNSUPPORTED)


async def sender_of(db: AsyncSession) -> str:
    """The sign of the branch: a client knows it better than the name of a company."""
    sign = next((b.sign for b in await all_branches(db) if b.sign), "")
    if sign:
        return sign
    company = next((c for c in await own_companies(db) if c.is_default), None)
    return short_name(company) if company else ""
