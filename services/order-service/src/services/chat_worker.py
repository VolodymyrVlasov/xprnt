"""What «Чати» do by themselves: read the channels, ring the bell.

Each reader has a loop of its own, so a slow mail server does not hold Telegram.
"""
import asyncio
import imaplib
import logging
from datetime import datetime, timezone
from typing import Any, Optional

import httpx
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from src.models.module import Modules
from src.services import bell, chats, mail, modules, telegram
from src.services.access import utcnow
from src.services.channels import box_of, cursor_of, keep_cursor
from src.services.files import keep_bytes
from src.services.telegram import NotSent, WrongKey

logger = logging.getLogger(__name__)
WAIT = 25
MAIL_EVERY = 30
TRIES = 3
# id of an update or of a letter → how many times it could not be written down
_failed: dict[str, int] = {}


async def _reading(db: AsyncSession, channel: str) -> Optional[dict]:
    """The cursor while the channel is on."""
    return await cursor_of(db, channel) if await modules.is_on(db, channel) else None


async def _state(sessions, channel: str, error: Optional[str]) -> None:
    """The state on the card of the module; written only when it changes."""
    async with sessions() as db:
        row = await db.get(Modules, channel)
        if row and row.error != error:
            row.error, row.checked_at = error, utcnow()
            await db.commit()


async def _step(sessions, channel: str, cursor: dict, name: str, do, moved: dict) -> bool:
    """Writes one message down together with the place where the reading goes on. False — try again later."""
    answer = None
    async with sessions() as db:
        now = await cursor_of(db, channel, lock=True)
        if not now or now["id"] != cursor["id"]:
            # connected anew while we were reading
            return False
        try:
            answer = await do(db, now)
            _failed.pop(name, None)
        except Exception as e:
            await db.rollback()
            _failed[name] = _failed.get(name, 0) + 1
            logger.warning("%s: a message is not written down: %s", channel, type(e).__name__)
            if _failed[name] < TRIES:
                return False
            # one strange message must not stop the rest
            _failed.pop(name)
            logger.error("%s: a message is skipped", channel)
            now = await cursor_of(db, channel, lock=True)
        await keep_cursor(db, channel, {**now, **moved})
        await db.commit()
    if answer:
        async with sessions() as db:
            try:
                await chats.say_closed(db, answer[1])
            except NotSent:
                logger.warning("%s: the auto reply is not sent", channel)
    return True


# ---------------------------------------------------------------- Telegram

FILES = ("document", "video", "audio", "voice", "video_note", "animation")
USUAL = {"voice": "Голосове повідомлення.ogg", "video": "Відео.mp4", "video_note": "Відео.mp4", "audio": "Аудіо.mp3", "animation": "Анімація.mp4"}


def _text(m: dict) -> str:
    if text := m.get("text") or m.get("caption"):
        return text
    if s := m.get("sticker"):
        return f"{s.get('emoji', '')} (стікер)".strip()
    if at := m.get("location"):
        return f"https://maps.google.com/?q={at['latitude']},{at['longitude']}"
    if c := m.get("contact"):
        return " ".join(x for x in ("Контакт:", c.get("first_name"), c.get("last_name"), c.get("phone_number")) if x)
    if m.get("photo") or any(m.get(k) for k in FILES):
        return ""
    return "Повідомлення, яке видно лише в Telegram"


def _attached(m: dict) -> Optional[tuple[str, str, str, int]]:
    """file_id, name, type, size"""
    if m.get("photo"):
        p = m["photo"][-1]
        return p["file_id"], f"photo_{m['message_id']}.jpg", "image/jpeg", p.get("file_size", 0)
    for k in FILES:
        if f := m.get(k):
            return f["file_id"], f.get("file_name") or USUAL.get(k, "file"), f.get("mime_type", ""), f.get("file_size", 0)
    return None


async def _file(token: str, m: dict) -> tuple[Optional[tuple[str, str, bytes]], str]:
    """The file, or what to write instead of it."""
    found = _attached(m)
    if not found:
        return None, ""
    file_id, name, kind, size = found
    data = None
    if size <= telegram.DOWNLOAD:
        for n in range(TRIES):
            try:
                data = await telegram.download(token, file_id)
                break
            except (httpx.HTTPError, ValueError):
                await asyncio.sleep(n)
        else:
            return None, f"Файл «{name}» не завантажився: відкрийте його в Telegram"
    return ((name, kind, data), "") if data is not None else (None, f"Файл «{name}» більший за 20 МБ: відкрийте його в Telegram")


def _incoming(m: dict, bot: str) -> Optional[chats.Incoming]:
    """None — not a talk with one person, or our own message."""
    chat, who = m["chat"], m.get("from", {})
    if chat.get("type") != "private" or str(m.get("sender_business_bot", {}).get("id")) == bot:
        return None
    connection = m.get("business_connection_id")
    ours = who.get("id") != chat["id"]
    nick = f"@{chat['username']}" if chat.get("username") else ""
    contact = m.get("contact", {})
    opened = not connection and (m.get("text") or "").split(" ")[0] == "/start"
    return chats.Incoming(
        channel="telegram", external_id=f"{connection}:{chat['id']}" if connection else str(chat["id"]), address=nick or f"id {chat['id']}",
        name=" ".join(x for x in (chat.get("first_name"), chat.get("last_name")) if x), message_id=str(m["message_id"]),
        text="Розмову з ботом розпочато" if opened else _text(m), at=datetime.fromtimestamp(m["date"], timezone.utc),
        direction="system" if opened else "out" if ours else "in",
        phone=_plus(contact["phone_number"]) if contact.get("user_id") == chat["id"] else None,
    )


def _groups(known: dict, m: dict, bot: str) -> Optional[dict]:
    """Groups where the bot is, id → title: «Розподіл коштів» is sent to one of them. None — nothing new."""
    chat = m["chat"]
    if chat.get("type") not in ("group", "supergroup"):
        return None
    key = str(chat["id"])
    gone = str(m.get("left_chat_member", {}).get("id")) == bot or "migrate_to_chat_id" in m
    now = {k: v for k, v in known.items() if k != key} if gone else {**known, key: chat.get("title", "")}
    return now if now != known else None


def _plus(phone: str) -> str:
    return phone if phone.startswith("+") else f"+{phone}"


async def _telegram_update(sessions, token: str, cursor: dict, u: dict) -> bool:
    bot = token.split(":")[0]
    moved: dict[str, Any] = {"offset": u["update_id"] + 1}
    m = u.get("message") or u.get("business_message")
    late = u.get("edited_message") or u.get("edited_business_message")
    x = _incoming(m or late, bot) if m or late else None
    got, instead = await _file(token, m) if x and m else (None, "")

    async def do(db: AsyncSession, now: dict):
        if b := u.get("business_connection"):
            off = [i for i in now["off"] if i != b["id"]]
            rights = b.get("rights") or {}
            able = b.get("is_enabled", True) and rights.get("can_reply", b.get("can_reply", True))
            moved["off"] = off if able else [*off, b["id"]]
        elif x and late:
            await chats.edited(db, x)
        elif x:
            x.text = "\n".join(t for t in (x.text, instead) if t)
            x.file = await keep_bytes(db, *got) if got else None
            return await chats.receive(db, x)
        elif m and (groups := _groups(now.get("groups", {}), m, bot)) is not None:
            moved["groups"] = groups

    return await _step(sessions, "telegram", cursor, f"telegram:{u['update_id']}", do, moved)


async def read_telegram(sessions, wait: int = WAIT) -> Optional[bool]:
    """One request for updates. None — the channel is off; False — it does not answer."""
    async with sessions() as db:
        cursor = await _reading(db, "telegram")
        token = await modules.secret_of(db, "telegram") if cursor else None
    if not token:
        return None
    try:
        got = await telegram.updates(token, cursor["offset"], wait)
    except WrongKey:
        await _state(sessions, "telegram", "Telegram не приймає ключ бота")
        return False
    except ValueError:
        await _state(sessions, "telegram", "Повідомлення бота отримує інша програма")
        return False
    except httpx.HTTPError:
        await _state(sessions, "telegram", "Telegram не відповідає")
        return False
    await _state(sessions, "telegram", None)
    for u in got:
        if not await _telegram_update(sessions, token, cursor, u):
            return False
    return True


# ---------------------------------------------------------------- e-mail

async def _letter(sessions, box: mail.Box, cursor: dict, uid: int, letter: Optional[mail.Letter]) -> bool:
    async def do(db: AsyncSession, _: dict):
        # newsletters are not talks; a robot is shown only to those who wrote to it: «the mailbox does not exist»
        if not letter or letter.address == box.address:
            return None
        x = chats.Incoming(
            channel="email", external_id=letter.address, address=letter.address, name=letter.name, message_id=letter.message_id,
            text=letter.text, at=letter.at, automatic=letter.automatic, thread={"subject": letter.subject, "ids": [letter.message_id]},
        )
        if letter.automatic and not await chats.knows(db, x):
            return None
        again = None
        # one file — one message, as in the messengers
        for n, f in enumerate(letter.files or [None]):
            x.file = await keep_bytes(db, *f) if f else None
            if n:
                x.message_id, x.text = f"{letter.message_id}#{n}"[-500:], ""
            again = await chats.receive(db, x) or again
        return again

    return await _step(sessions, "email", cursor, f"email:{uid}", do, {"next": uid + 1})


async def read_mail(sessions) -> Optional[bool]:
    async with sessions() as db:
        cursor = await _reading(db, "email")
        box = await box_of(db) if cursor else None
    if not box:
        return None
    try:
        validity, start, letters = await run_in_threadpool(mail.fetch, box, cursor["validity"], cursor["next"])
    except WrongKey:
        await _state(sessions, "email", "Пошта не приймає пароль")
        return False
    except (OSError, ValueError, imaplib.IMAP4.error):
        await _state(sessions, "email", "Сервер пошти не відповідає")
        return False
    await _state(sessions, "email", None)
    if validity != cursor["validity"]:
        async with sessions() as db:
            now = await cursor_of(db, "email", lock=True)
            if now and now["id"] == cursor["id"]:
                await keep_cursor(db, "email", {**now, "validity": validity, "next": start})
                await db.commit()
        return True
    for uid, letter in letters:
        if not await _letter(sessions, box, cursor, uid, letter):
            return False
    return True


# ---------------------------------------------------------------- loops

async def _loop(name: str, step, pause: float, idle: float) -> None:
    while True:
        try:
            worked = await step()
        except Exception as e:
            # only the type: the text of an error may hold a key
            logger.warning("%s: %s", name, type(e).__name__)
            worked = False
        await asyncio.sleep(pause if worked else idle)


async def follow_telegram(sessions) -> None:
    await _loop("telegram", lambda: read_telegram(sessions), 0, 5)


async def follow_mail(sessions) -> None:
    await _loop("email", lambda: read_mail(sessions), MAIL_EVERY, MAIL_EVERY)


STEPS = (chats.forget_sending, bell.waiting, bell.urgent, bell.silent, bell.unknown_payments, bell.preflight)


async def ring_once(sessions) -> None:
    for step in STEPS:
        try:
            async with sessions() as db:
                await step(db)
        except Exception as e:
            logger.warning("%s: %s", step.__name__, type(e).__name__)


async def follow_bell(sessions, every: float = 60) -> None:
    while True:
        await ring_once(sessions)
        await asyncio.sleep(every)
