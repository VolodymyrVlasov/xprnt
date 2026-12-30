"""Telegram Bot API: the bot itself and the bot connected to a number (Telegram for business).

https://core.telegram.org/bots/api, checked on 29.12.2026. The bot asks for updates itself, so the server needs no address
on the internet. Nothing here knows about conversations: that is chats.py.
"""
import logging
from pathlib import Path
from typing import Any, Optional

import httpx

# the address of a request holds the key of the bot: httpx would write it into the log
logging.getLogger("httpx").setLevel(logging.WARNING)

API = "https://api.telegram.org"
UPDATES = ["message", "edited_message", "business_connection", "business_message", "edited_business_message"]
TEXT, CAPTION = 4096, 1024
DOWNLOAD, UPLOAD = 20 * 1024 * 1024, 50 * 1024 * 1024
# the bot may answer for the number only so long after the last message of the client
WINDOW_HOURS = 24


class NotSent(Exception):
    """The service has refused: the message has certainly not gone."""


class Unknown(Exception):
    """The service has not answered: the message may have gone, so it is never sent again by itself."""


class WrongKey(Exception):
    pass


def client(timeout: float = 30) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout)


async def _call(token: str, method: str, body: dict[str, Any], timeout: float = 30) -> Any:
    """Only reads; raises httpx.HTTPError when there is no answer."""
    async with client(timeout) as c:
        r = await c.post(f"{API}/bot{token}/{method}", json=body)
    if r.status_code in (401, 404):
        raise WrongKey
    a = r.json()
    if not a.get("ok"):
        raise ValueError(str(a.get("description", "")))
    return a["result"]


async def me(token: str) -> dict[str, Any]:
    return await _call(token, "getMe", {}, 10)


async def webhook(token: str) -> str:
    """Where another program takes the messages of this bot; empty — nowhere."""
    return (await _call(token, "getWebhookInfo", {}, 10)).get("url", "")


async def updates(token: str, offset: int, wait: int) -> list[dict[str, Any]]:
    return await _call(token, "getUpdates", {"offset": offset, "timeout": wait, "allowed_updates": UPDATES}, wait + 15)


async def download(token: str, file_id: str) -> Optional[bytes]:
    """None — too big for a bot."""
    try:
        found = await _call(token, "getFile", {"file_id": file_id})
    except ValueError:
        return None
    async with client(120) as c:
        r = await c.get(f"{API}/file/bot{token}/{found['file_path']}")
        r.raise_for_status()
        return r.content


def _length(text: str) -> int:
    """Telegram counts in UTF-16: an emoji is two."""
    return len(text.encode("utf-16-le")) // 2


def pieces(text: str, limit: int = TEXT) -> list[str]:
    """A long text goes as several messages, cut between lines when it can be."""
    out, left = [], text
    while _length(left) > limit:
        n = limit
        while _length(left[:n]) > limit:
            n -= _length(left[:n]) - limit
        cut = max(left.rfind("\n\n", 0, n), 0) or max(left.rfind("\n", 0, n), 0) or max(left.rfind(" ", 0, n), 0) or n
        out.append(left[:cut].rstrip())
        left = left[cut:].lstrip()
    return [*out, left] if left else out


WHY = {
    "bot was blocked": "Клієнт заблокував бот",
    "user is deactivated": "Клієнт видалив обліковий запис Telegram",
    "chat not found": "Telegram не знаходить цього клієнта",
    "business_peer": "Telegram не дозволяє відповісти: 24 год минули або бот відключено від номера",
    "business connection": "Бот відключено від номера в Telegram",
}


async def _send(token: str, method: str, timeout: float, **request: Any) -> int:
    try:
        async with client(timeout) as c:
            r = await c.post(f"{API}/bot{token}/{method}", **request)
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ProxyError):
        raise NotSent("Telegram не відповідає")
    except httpx.HTTPError:
        raise Unknown
    try:
        a = r.json()
    except ValueError:
        raise Unknown
    if a.get("ok"):
        return a["result"]["message_id"]
    if r.status_code >= 500:
        raise Unknown
    if r.status_code in (401, 404):
        raise NotSent("Telegram не приймає ключ бота")
    if r.status_code == 429:
        raise NotSent(f"Telegram просить зачекати {a.get('parameters', {}).get('retry_after', 60)} с")
    text = str(a.get("description", "")).lower()
    raise NotSent(next((v for k, v in WHY.items() if k in text), "Telegram не прийняв повідомлення"))


async def send(token: str, chat_id: str, connection: Optional[str], text: str, file: Optional[tuple[str, Path]]) -> int:
    """Returns the id of the last message."""
    to: dict[str, Any] = {"chat_id": int(chat_id), **({"business_connection_id": connection} if connection else {})}
    parts = pieces(text)
    caption = parts.pop() if file and len(parts) == 1 and _length(parts[0]) <= CAPTION else ""
    last, gone = 0, False
    try:
        for part in parts:
            last = await _send(token, "sendMessage", 30, json={**to, "text": part})
            gone = True
        if file:
            name, path = file
            form = {k: str(v) for k, v in {**to, **({"caption": caption} if caption else {})}.items()}
            with path.open("rb") as f:
                last = await _send(token, "sendDocument", 180, data=form, files={"document": (name, f)})
    except NotSent:
        # the client has got a part of it
        if gone:
            raise Unknown
        raise
    return last
