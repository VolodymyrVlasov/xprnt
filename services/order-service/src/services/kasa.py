"""Вчасно.Каса, API v3 (https://wiki-kasa.vchasno.ua/uk/cloud/CloudAPI, read by Claude on 29.12.2026).

Only requests and answers; when a receipt is issued is decided in receipts.py. It has never been run with a real
register: no real receipt may be issued without Володимир.
"""
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Optional

import httpx

from src.services import connections
from src.services.access import utcnow
from src.services.order_base import cents
from src.services.staff import KYIV

logger = logging.getLogger(__name__)

HOST = "https://kasa.vchasno.ua"
OPEN, SALE, RETURN, CASH_IN, CASH_OUT, Z_REPORT, STATUS = 0, 1, 2, 3, 4, 11, 18
SILENT = "Вчасно.Каса не відповідає"
WRONG_KEY = "Вчасно.Каса не приймає ключ"
# «нема відкритої зміни», «зміна триває понад 24 год»
NO_SHIFT, OLD_SHIFT = 2007, 2008
# the request may have been carried out: timeouts, inner errors, a collision
UNSURE = {500, 502, 1006, 1015, 1016, 2002, 2005}
# refused before the register has looked at the receipt: a wrong key, maintenance
UNHEARD = (401, 403, 1170)
PAY_TYPE = {"cash": 0, "card": 2, "monopay": 16, "liqpay": 17}
TAX_VAT, TAX_NONE = 1, 2


@dataclass
class Answer:
    ok: bool
    code: Optional[int] = None
    text: str = ""
    info: dict[str, Any] = field(default_factory=dict)
    # not carried out for certain; otherwise only the same tag may be sent again
    sure: bool = True
    # the same request may help later
    again: bool = False

    @property
    def error(self) -> dict[str, Any]:
        return {"code": self.code, "text": self.text}

    @property
    def at(self) -> datetime:
        try:
            return datetime.strptime(str(self.info["dt"]), "%Y%m%d%H%M%S").replace(tzinfo=KYIV).astimezone(timezone.utc)
        except (KeyError, ValueError):
            return utcnow()

    @property
    def number(self) -> Optional[str]:
        return str(self.info.get("doccode") or "") or None

    @property
    def shift(self) -> Optional[int]:
        n = self.info.get("shift_link")
        return n if isinstance(n, int) and not isinstance(n, bool) else None

    @property
    def drawer(self) -> Optional[Decimal]:
        n = self.info.get("safe")
        return cents(n) if isinstance(n, (int, float)) and not isinstance(n, bool) else None


def _read(status: int, body: Any) -> Answer:
    if not isinstance(body, dict) or not isinstance(body.get("res"), int):
        if status in (401, 403):
            return Answer(False, status, WRONG_KEY)
        return Answer(False, None, SILENT, sure=False, again=True)
    code, action = body["res"], body.get("res_action")
    if code == 0:
        info = body.get("info")
        return Answer(True, info=info if isinstance(info, dict) else {})
    if code in (401, 403):
        return Answer(False, code, WRONG_KEY)
    text = str(body.get("errortxt") or SILENT)[:300]
    unsure = code in UNSURE or action == 2
    return Answer(False, code, text, sure=not unsure, again=unsure or action == 1)


async def execute(key: str, task: int, tag: str = "", userinfo: Optional[dict] = None, **fiscal: Any) -> Answer:
    body: dict[str, Any] = {"source": "xprnt", "fiscal": {"task": task, **fiscal}}
    if tag:
        body["tag"] = tag
    if userinfo:
        body["userinfo"] = userinfo
    try:
        async with connections.client(25) as c:
            r = await c.post(f"{HOST}/api/v3/fiscal/execute", json=body, headers={"Authorization": key})
        return _read(r.status_code, r.json())
    except (httpx.ConnectError, httpx.ConnectTimeout):
        return Answer(False, None, SILENT, again=True)
    except (httpx.HTTPError, ValueError) as e:
        logger.warning("Вчасно.Каса has not answered: %s", type(e).__name__)
        return Answer(False, None, SILENT, sure=False, again=True)


async def find_receipt(number: str) -> Optional[dict[str, Any]]:
    """A receipt by its fiscal number, open to everyone; None — there is none. Raises httpx.HTTPError, ValueError."""
    async with connections.client() as c:
        r = await c.get(f"{HOST}/c/{number}.json")
    if r.status_code in (400, 404):
        return None
    r.raise_for_status()
    body = r.json()
    if not isinstance(body, dict) or not isinstance(body.get("data"), dict):
        raise ValueError("Not a receipt")
    return body


async def send_link(key: str, number: str, recipient: str) -> Optional[str]:
    """What is wrong; None — sent."""
    channel = "email" if "@" in recipient else "cascade"
    try:
        async with connections.client(25) as c:
            r = await c.post(
                f"{HOST}/api/v3/notifications/checks", headers={"Authorization": key},
                json={"recipient": recipient, "channel": channel, "check": number},
            )
        body = r.json()
    except (httpx.HTTPError, ValueError):
        return SILENT
    if r.status_code < 400 and isinstance(body, dict) and body.get("check_id"):
        return None
    reason = body.get("reason") if isinstance(body, dict) else None
    return str(reason)[:200] if reason else SILENT
