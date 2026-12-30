"""The bridge to the programs for files that are connected by an address.

Our contract, docs/admin-design/specs/46-modules.md:
POST {address}/process, multipart: `file` — the original, `job` — JSON {place, values, context}; `Authorization: Bearer {key}`.
image → 200 with the body of the new picture (PNG, JPEG, WebP, PDF or SVG by its Content-Type);
a file it cannot work on → 422 {"detail": "why"}.
"""
import json
import logging
import tempfile
from pathlib import Path
from typing import Any

import httpx
from fastapi import HTTPException

from src.models.module import FilePrograms
from src.services import connections
from src.services.access import utcnow
from src.services.files import MB
from src.services.modules import UNREADABLE
from src.services.vault import unseal

logger = logging.getLogger(__name__)

SECONDS = 120
ANSWER_MB = 300


class Refused(Exception):
    """The program works, but not with this file; the text is for the person."""


class Silent(Exception):
    """The program does not answer or does not take the key; the text is for the person."""


def _detail(body: bytes) -> str:
    try:
        text = json.loads(body).get("detail")
    except (ValueError, AttributeError):
        return ""
    return text.strip()[:300] if isinstance(text, str) else ""


async def _receive(r: httpx.Response, to: Path) -> None:
    size = 0
    with to.open("wb") as f:
        async for part in r.aiter_bytes():
            size += len(part)
            if size > ANSWER_MB * MB:
                raise Refused(f"Відповідь більша за {ANSWER_MB} МБ")
            f.write(part)


async def _request(p: FilePrograms, method: str, path: str, to: Path, **body: Any) -> str:
    """Writes the answer to a file, returns its type."""
    key = unseal(p.secret) if p.secret else ""
    if key is None:
        raise Silent(UNREADABLE)
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    try:
        async with connections.client(SECONDS) as c, c.stream(method, f"{p.source}{path}", headers=headers, **body) as r:
            if r.status_code in (401, 403):
                raise Silent(f"«{p.name}» не приймає ключ")
            await _receive(r, to)
            if r.status_code >= 500:
                raise Silent(f"«{p.name}» відповідає помилкою {r.status_code}")
            if r.status_code != 200:
                raise Refused(_detail(to.read_bytes()[:10_000]) or f"«{p.name}» не може обробити цей файл")
            return r.headers.get("content-type", "").partition(";")[0].strip().lower()
    except (httpx.HTTPError, httpx.InvalidURL) as e:
        logger.warning("Program %s does not answer: %s", p.id, type(e).__name__)
        raise Silent(f"«{p.name}» не відповідає")


def folder() -> tempfile.TemporaryDirectory:
    return tempfile.TemporaryDirectory(prefix="program-")


async def process(p: FilePrograms, file: Path, name: str, values: dict, context: dict, to: Path) -> str:
    """Raises Refused or Silent."""
    job = json.dumps({"place": p.place, "values": values, "context": context}, ensure_ascii=False)
    with file.open("rb") as f:
        return await _request(p, "POST", "/process", to, files={"file": (name, f)}, data={"job": job})


def answered(p: FilePrograms, ok: bool) -> None:
    """«Працює» or «Не відповідає» on its card. Without commit."""
    p.answers, p.checked_at = ok, utcnow()


def http_error(e: Exception) -> HTTPException:
    return HTTPException(422 if isinstance(e, Refused) else 503, str(e))
