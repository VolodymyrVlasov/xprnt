"""LiqPay (API v7) and monopay (acquiring of monobank): requests and what an answer means. Documentation read by Claude
on 29.12.2026. What is done with a payment is decided in acquiring.py. Never run with a real key.
"""
import base64
import hashlib
import hmac
import json
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Optional
from urllib.parse import urlencode

import httpx

from src.services import connections
from src.services.access import utcnow
from src.services.order_base import cents

logger = logging.getLogger(__name__)

LIQPAY, MONO = "https://www.liqpay.ua/api", "https://api.monobank.ua/api/merchant"
NAME = {"liqpay": "LiqPay", "monopay": "Monopay"}
HRYVNIA = 980
# «платіж успішний»; the rest of them differ only in when LiqPay pays it out to the company
LIQPAY_PAID = ("success", "wait_compensation", "wait_reserve")
LIQPAY_WAITS = ("processing", "prepared", "wait_accept", "wait_card", "wait_secure", "wait_lc", "hold_wait", "cash_wait", "3ds_verify", "otp_verify", "p24_verify")


class GatewayError(Exception):
    """`sure` — the request has not been carried out for certain."""

    def __init__(self, text: str, code: Optional[int] = None, sure: bool = False, wrong_key: bool = False):
        super().__init__(text)
        self.text, self.code, self.sure, self.wrong_key = text, code, sure, wrong_key

    @property
    def error(self) -> dict[str, Any]:
        return {"code": self.code, "text": self.text}


@dataclass
class Status:
    # none — nobody has paid yet, waits — it is on its way, paid, closed — cannot be paid any more, reversed — all given back
    state: str
    external_id: str = ""
    amount: Decimal = Decimal(0)
    at: datetime = field(default_factory=utcnow)
    details: dict[str, str] = field(default_factory=dict)
    # monopay: extRef → success, processing, failure
    refunds: dict[str, str] = field(default_factory=dict)


async def _send(service: str, method: str, url: str, **x: Any) -> Any:
    try:
        async with connections.client(25) as c:
            r = await c.request(method, url, **x)
        body = r.json()
    except (httpx.ConnectError, httpx.ConnectTimeout):
        raise GatewayError(f"{NAME[service]} не відповідає", sure=True)
    except (httpx.HTTPError, ValueError) as e:
        logger.warning("%s has not answered: %s", service, type(e).__name__)
        raise GatewayError(f"{NAME[service]} не відповідає")
    if r.status_code in (401, 403):
        raise GatewayError(f"{NAME[service]} не приймає ключ", r.status_code, sure=True, wrong_key=True)
    if r.status_code == 429:
        raise GatewayError(f"{NAME[service]} просить зачекати", 429, sure=True)
    if r.status_code >= 500 or not isinstance(body, dict):
        raise GatewayError(f"{NAME[service]} не відповідає", r.status_code)
    if r.status_code >= 400:
        raise GatewayError(f"{NAME[service]}: {str(body.get('errText') or body.get('err_description') or r.status_code)[:200]}", r.status_code, sure=True)
    return body


def _clean(details: dict[str, Any]) -> dict[str, str]:
    return {k: str(v)[:64] for k, v in details.items() if v}


# ---------------------------------------------------------------- LiqPay

def _signature(private: str, data: str) -> str:
    return base64.b64encode(hashlib.sha3_256(f"{private}{data}{private}".encode()).digest()).decode()


def _signed(public: str, private: str, **params: Any) -> dict[str, str]:
    data = base64.b64encode(json.dumps({"version": 7, "public_key": public, **params}, ensure_ascii=False).encode()).decode()
    return {"data": data, "signature": _signature(private, data)}


def liqpay_notice(private: str, data: str, signature: str) -> bool:
    return hmac.compare_digest(_signature(private, data).encode(), signature.encode())


def liqpay_order(data: str) -> Optional[str]:
    try:
        body = json.loads(base64.b64decode(data, validate=True))
        return str(body["order_id"])
    except (ValueError, KeyError, TypeError):
        return None


async def _liqpay(public: str, private: str, **params: Any) -> dict[str, Any]:
    return await _send("liqpay", "POST", f"{LIQPAY}/request", data=_signed(public, private, **params))


def _liqpay_problem(body: dict[str, Any]) -> GatewayError:
    code = str(body.get("err_code") or body.get("code") or "")
    if "public_key" in code or "signature" in code:
        return GatewayError("LiqPay не приймає ключ", sure=True, wrong_key=True)
    return GatewayError(f"LiqPay: {str(body.get('err_description') or code or 'помилка')[:200]}", sure=True)


def _unknown(body: dict[str, Any]) -> bool:
    code = str(body.get("err_code") or body.get("code") or "")
    return body.get("result") == "error" and "not_found" in code and "public_key" not in code


async def _liqpay_status(public: str, private: str, link_id: str, test: bool) -> Status:
    b = await _liqpay(public, private, action="status", order_id=link_id)
    if _unknown(b):
        return Status("none")
    state = b.get("status")
    if state in LIQPAY_PAID or (test and state == "sandbox") or state == "reversed":
        if b.get("currency") != "UAH":
            raise GatewayError("LiqPay: оплата не в гривні", sure=True)
        at = datetime.fromtimestamp(int(b["end_date"]) / 1000, timezone.utc) if b.get("end_date") else utcnow()
        details = {
            "rrn": b.get("rrn_debit"), "auth_code": b.get("authcode_debit"), "cardmask": b.get("sender_card_mask2"),
            "paysys": b.get("sender_card_type"), "bank_name": b.get("sender_card_bank"),
        }
        return Status("reversed" if state == "reversed" else "paid", str(b.get("payment_id") or link_id), cents(b["amount"]), at, _clean(details))
    if state in LIQPAY_WAITS:
        return Status("waits")
    if state is None and b.get("result") == "error":
        raise _liqpay_problem(b)
    # «try_again», «failure», «error»: the client may still pay by the same link
    return Status("none")


async def _liqpay_refund(public: str, private: str, link_id: str, amount: Decimal) -> str:
    b = await _liqpay(public, private, action="refund", order_id=link_id, amount=float(amount))
    if b.get("result") == "ok" or b.get("status") == "reversed":
        # `wait_amount`: LiqPay gives it back from the next payments of the company
        return "done"
    raise _liqpay_problem(b)


# ---------------------------------------------------------------- monopay

async def _mono(key: str, method: str, path: str, **x: Any) -> dict[str, Any]:
    return await _send("monopay", method, f"{MONO}/{path}", headers={"X-Token": key}, **x)


async def _mono_status(key: str, invoice: str) -> Status:
    b = await _mono(key, "GET", "invoice/status", params={"invoiceId": invoice})
    state = b.get("status")
    refunds = {str(c.get("extRef")): str(c.get("status")) for c in b.get("cancelList") or []}
    if state in ("success", "reversed"):
        if b.get("ccy") != HRYVNIA:
            raise GatewayError("Monopay: оплата не в гривні", sure=True)
        info = b.get("paymentInfo") or {}
        at = datetime.fromisoformat(b["modifiedDate"].replace("Z", "+00:00")) if b.get("modifiedDate") and not refunds else utcnow()
        details = {
            "rrn": info.get("rrn"), "auth_code": info.get("approvalCode"), "cardmask": info.get("maskedPan"),
            "paysys": info.get("paymentSystem"), "bank_name": info.get("bank"), "term_id": info.get("terminal"),
        }
        return Status("reversed" if state == "reversed" else "paid", invoice, cents(Decimal(b["amount"]) / 100), at, _clean(details), refunds)
    if state in ("processing", "hold"):
        return Status("waits")
    return Status("closed" if state == "expired" else "none")


async def _mono_refund(key: str, invoice: str, refund_id: str, amount: Decimal) -> str:
    b = await _mono(key, "POST", "invoice/cancel", json={"invoiceId": invoice, "extRef": refund_id, "amount": int(amount * 100)})
    if b.get("status") == "failure":
        raise GatewayError("Monopay відмовив у поверненні", sure=True)
    return "done" if b.get("status") == "success" else "asked"


# ---------------------------------------------------------------- both

async def seller(service: str, public: str, key: str) -> str:
    """A safe question: the id of the seller; raises GatewayError when the key does not work."""
    if service == "monopay":
        return str((await _mono(key, "GET", "details")).get("merchantId") or "")
    b = await _liqpay(public, key, action="status", order_id=f"check-{uuid.uuid4()}")
    if not _unknown(b):
        raise _liqpay_problem(b)
    return public


async def make_link(
    service: str, public: str, key: str, link_id: str, number: str, amount: Decimal, until: datetime, notify: str, back: str
) -> tuple[Optional[str], str]:
    """(invoiceId, address of the page of payment)"""
    # a sale of goods, as in every document
    text = f"Оплата за друковану продукцію, замовлення {number}"
    if service == "liqpay":
        params: dict[str, Any] = {
            "action": "pay", "amount": float(amount), "currency": "UAH", "description": text, "order_id": link_id, "language": "uk",
            "expired_date": until.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
        }
        params |= {k: v for k, v in (("server_url", notify), ("result_url", back)) if v}
        return None, f"{LIQPAY}/3/checkout?{urlencode(_signed(public, key, **params))}"
    body: dict[str, Any] = {
        "amount": int(amount * 100), "ccy": HRYVNIA, "merchantPaymInfo": {"reference": link_id, "destination": text},
        "validity": max(60, int((until - utcnow()).total_seconds())), "paymentType": "debit",
    }
    body |= {k: v for k, v in (("webHookUrl", notify), ("redirectUrl", back)) if v}
    b = await _mono(key, "POST", "invoice/create", json=body)
    if not b.get("invoiceId") or not str(b.get("pageUrl", "")).startswith("https://"):
        raise GatewayError("Monopay відповів не так, як очікувалося")
    return str(b["invoiceId"]), str(b["pageUrl"])


async def status(service: str, public: str, key: str, link_id: str, invoice: Optional[str], test: bool) -> Status:
    try:
        return await (_liqpay_status(public, key, link_id, test) if service == "liqpay" else _mono_status(key, invoice or ""))
    except (ArithmeticError, AttributeError, KeyError, TypeError, ValueError):
        raise GatewayError(f"{NAME[service]} відповів не так, як очікувалося")


async def refund(service: str, public: str, key: str, link_id: str, invoice: Optional[str], refund_id: str, amount: Decimal) -> str:
    """`done` or `asked`: it has not finished yet. Raises GatewayError."""
    if service == "liqpay":
        return await _liqpay_refund(public, key, link_id, amount)
    return await _mono_refund(key, invoice or "", refund_id, amount)
