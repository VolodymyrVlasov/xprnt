"""Asks a service whether the saved key works. Nothing is sent to a client and nothing is paid for.

The answers to a wrong key were checked by Claude on 29.12.2026 with real requests.
"""
from typing import Optional

import httpx

from src.services import novaposhta
from src.services.google_auth import GOOGLE_TOKEN_URL
from src.services.sms import TurboSMSService

SILENT = "Сервіс не відповідає"
WRONG_KEY = "Сервіс не приймає ключ"


def client(timeout: float = 10) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout)


def _by_status(status: int) -> Optional[str]:
    if status in (401, 403):
        return WRONG_KEY
    return None if status < 400 else SILENT


async def sms(key: str, sender: str) -> Optional[str]:
    # TurboSMS answers 200 to everything, the result is in the body
    answer = await TurboSMSService(key, sender).balance()
    code = answer.get("response_code")
    if code == 0:
        return None
    return WRONG_KEY if code in (103, 105, 301) else f"TurboSMS: {answer.get('response_status')}"


async def google(client_id: str, secret: str, redirect_uri: str) -> Optional[str]:
    """A code that cannot exist: Google first checks the client and only then the code."""
    form = {"code": "check", "client_id": client_id, "client_secret": secret, "redirect_uri": redirect_uri, "grant_type": "authorization_code"}
    async with client() as c:
        r = await c.post(GOOGLE_TOKEN_URL, data=form)
    if r.status_code in (400, 401):
        error = r.json().get("error")
        return "Google не приймає Client ID або Client secret" if error in ("invalid_client", "unauthorized_client") else None
    return SILENT


async def edo(token: str) -> Optional[str]:
    async with client() as c, c.stream("GET", "https://vchasno.ua/api/v2/documents", headers={"Authorization": token}) as r:
        return _by_status(r.status_code)


async def claude(key: str) -> Optional[str]:
    headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}
    async with client() as c:
        r = await c.get("https://api.anthropic.com/v1/models", params={"limit": 1}, headers=headers)
    return _by_status(r.status_code)


async def np(key: str) -> Optional[str]:
    try:
        await novaposhta.sender(key)
    except novaposhta.NpError as e:
        return str(e.detail)
    return None


async def local_model(address: str) -> Optional[str]:
    async with client() as c, c.stream("GET", address) as r:
        return None if r.status_code < 500 else "Сервер моделі не відповідає"
