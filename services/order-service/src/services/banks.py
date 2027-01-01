"""Statements of the banks: «Автоклієнт» of ПриватБанк and the personal API of monobank (documentation read by Claude on 29.12.2026).

Only requests and answers: nothing is paid here and nothing can be. What an operation means is decided in bank.py.
Never run with a real token.
"""
import asyncio
import logging
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Optional

import httpx

from src.services import connections
from src.services.order_base import cents
from src.services.staff import KYIV

logger = logging.getLogger(__name__)

PRIVAT, MONO = "https://acp.privatbank.ua/api/statements", "https://api.monobank.ua"
NAME = {"privat": "ПриватБанк", "mono": "monobank"}
# ПриватБанк: not more than a request a second; monobank: one a minute, kept by the caller
PAUSE = 1.0
PRIVAT_PAGE, PRIVAT_PAGES = 100, 100
MONO_ROWS = 500
# monobank gives 31 days and an hour at once
WINDOW = timedelta(days=30)
HRYVNIA = 980
# the accounts of ПриватБанк that are read; monobank gives no hryvnia equivalent, so only its hryvnia accounts
CURRENCIES = ("UAH", "EUR", "USD")


class BankError(Exception):
    def __init__(self, text: str, code: Optional[int] = None, wait: bool = False):
        super().__init__(text)
        self.text, self.code, self.wait = text, code, wait

    @property
    def error(self) -> dict[str, Any]:
        return {"code": self.code, "text": self.text}


@dataclass
class Account:
    id: str
    iban: str
    balance: Decimal
    # a card of a person, not the account of a business
    personal: bool = False
    currency: str = "UAH"

    @property
    def key(self) -> str:
        """One IBAN may hold several currencies."""
        return f"{self.iban}:{self.currency}"


@dataclass
class Item:
    external_id: str
    document_no: str
    at: datetime
    party: str
    party_code: Optional[str]
    party_iban: Optional[str]
    purpose: str
    # hryvnia; for an account in a currency — the equivalent the bank gives
    amount: Decimal
    currency: str = "UAH"
    # what has come in the currency of the account
    foreign: Optional[Decimal] = None


@dataclass
class Statement:
    items: list[Item] = field(default_factory=list)
    balance: Optional[Decimal] = None
    # monobank: there is more, the next request has to end here
    rest: Optional[datetime] = None


async def _get(bank: str, url: str, headers: dict[str, str], params: Optional[dict[str, Any]] = None) -> Any:
    silent = BankError(f"{NAME[bank]} не відповідає")
    try:
        async with connections.client(25) as c:
            r = await c.get(url, headers=headers, params=params)
        body = r.json()
    except (httpx.HTTPError, ValueError) as e:
        logger.warning("%s has not answered: %s", bank, type(e).__name__)
        raise silent
    if r.status_code == 429:
        raise BankError(f"{NAME[bank]} просить зачекати хвилину", 429, wait=True)
    if r.status_code in (401, 403) or (isinstance(body, dict) and body.get("code") == "VE014"):
        raise BankError(f"{NAME[bank]} не приймає токен", r.status_code)
    if r.status_code != 200 or (bank == "privat" and (not isinstance(body, dict) or body.get("status") != "SUCCESS")):
        text = body.get("message") or body.get("errorDescription") if isinstance(body, dict) else None
        raise BankError(f"{NAME[bank]}: {str(text)[:200]}", r.status_code) if text else silent
    return body


# ---------------------------------------------------------------- ПриватБанк

def _privat_headers(key: str) -> dict[str, str]:
    return {"token": key, "User-Agent": "order-service", "Content-Type": "application/json;charset=utf8"}


async def _privat_pages(key: str, path: str, name: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for _ in range(PRIVAT_PAGES):
        body = await _get("privat", f"{PRIVAT}/{path}", _privat_headers(key), {**params, "limit": PRIVAT_PAGE})
        rows += [x for x in body.get(name) or [] if isinstance(x, dict)]
        if not body.get("exist_next_page"):
            return rows
        params = {**params, "followId": body.get("next_page_id")}
        await asyncio.sleep(PAUSE)
    raise BankError("ПриватБанк: виписка завелика")


async def _privat_ready(key: str) -> None:
    s = (await _get("privat", f"{PRIVAT}/settings", _privat_headers(key))).get("settings") or {}
    if s.get("phase") != "WRK" or s.get("work_balance") == "Y":
        raise BankError("ПриватБанк проводить регламентні роботи", wait=True)
    await asyncio.sleep(PAUSE)


def _day(text: Any) -> datetime:
    try:
        return datetime.strptime(str(text)[:10], "%d.%m.%Y")
    except ValueError:
        return datetime.min


async def _privat_accounts(key: str, iban: str = "") -> list[Account]:
    """The accounts, each once: `interim` covers the last closed day and today, an account has a row for each."""
    rows = await _privat_pages(key, "balance/interim", "balances", {"acc": iban} if iban else {})
    latest: dict[tuple[str, str], dict[str, Any]] = {}
    # `dpd` is the day of the last movement: the row with the later one has the newer balance, whatever their order
    for x in sorted((x for x in rows if x.get("currency") in CURRENCIES and x.get("acc")), key=lambda x: _day(x.get("dpd"))):
        latest[str(x["acc"]), str(x["currency"])] = x
    return [Account(acc, acc, cents(x.get("balanceOut") or 0), currency=cur) for (acc, cur), x in latest.items()]


def _privat_item(x: dict[str, Any], currency: str = "UAH") -> Optional[Item]:
    """Only what has been carried out."""
    if x.get("PR_PR") != "r" or x.get("FL_REAL", "r") != "r" or x.get("CCY") != currency or x.get("TRANTYPE") not in ("C", "D"):
        return None
    at = datetime.strptime(x["DATE_TIME_DAT_OD_TIM_P"], "%d.%m.%Y %H:%M:%S").replace(tzinfo=KYIV)
    sign = 1 if x["TRANTYPE"] == "C" else -1
    foreign = None if currency == "UAH" else sign * cents(x["SUM"])
    return Item(
        external_id=f"{x['REF']}{x.get('REFN') or ''}", document_no=str(x.get("NUM_DOC") or ""), at=at.astimezone(timezone.utc),
        party=str(x.get("AUT_CNTR_NAM") or "—").strip(), party_code=x.get("AUT_CNTR_CRF") or None, party_iban=x.get("AUT_CNTR_ACC") or None,
        purpose=str(x.get("OSND") or "").strip(), amount=sign * cents(x["SUM" if currency == "UAH" else "SUM_E"]),
        currency=currency, foreign=foreign,
    )


async def _privat(key: str, account: dict[str, Any], since: datetime, till: datetime) -> Statement:
    await _privat_ready(key)
    currency = account.get("currency") or "UAH"
    now = await _privat_accounts(key, account["iban"])
    await asyncio.sleep(PAUSE)
    day = lambda at: at.astimezone(KYIV).strftime("%d-%m-%Y")  # noqa: E731
    rows = await _privat_pages(key, "transactions", "transactions", {"acc": account["iban"], "startDate": day(since), "endDate": day(till)})
    items = [i for x in rows if (i := _privat_item(x, currency))]
    return Statement(items, next((a.balance for a in now if a.iban == account["iban"] and a.currency == currency), None))


# ---------------------------------------------------------------- monobank

async def _mono_accounts(key: str) -> list[Account]:
    body = await _get("mono", f"{MONO}/personal/client-info", {"X-Token": key})
    if not isinstance(body, dict):
        raise BankError("monobank не відповідає")
    managed = [a for c in body.get("managedClients") or [] for a in c.get("accounts") or []]
    out = [
        Account(str(a["id"]), str(a["iban"]), cents(a.get("balance", 0)) / 100, a.get("type") != "fop")
        for a in body.get("accounts") or [] if a.get("currencyCode") == HRYVNIA and a.get("iban")
    ]
    return out + [Account(str(a["id"]), str(a["iban"]), cents(a.get("balance", 0)) / 100) for a in managed if a.get("currencyCode") == HRYVNIA and a.get("iban")]


def _mono_item(x: dict[str, Any]) -> Optional[Item]:
    # held money may still go back
    if x.get("hold"):
        return None
    purpose = " · ".join(str(t).strip() for t in (x.get("description"), x.get("comment")) if t)
    return Item(
        external_id=str(x["id"]), document_no=str(x.get("receiptId") or x.get("invoiceId") or ""), at=datetime.fromtimestamp(x["time"], timezone.utc),
        party=str(x.get("counterName") or x.get("description") or "—").strip(), party_code=x.get("counterEdrpou") or None,
        party_iban=x.get("counterIban") or None, purpose=purpose, amount=cents(Decimal(x["amount"]) / 100),
    )


async def _mono(key: str, account: dict[str, Any], since: datetime, till: datetime) -> Statement:
    url = f"{MONO}/personal/statement/{account['id']}/{int(since.timestamp())}/{int(till.timestamp())}"
    rows = await _get("mono", url, {"X-Token": key})
    if not isinstance(rows, list):
        raise BankError("monobank не відповідає")
    last = max(rows, key=lambda x: x["time"], default=None)
    balance = cents(Decimal(last["balance"]) / 100) if last and "balance" in last else None
    first = min((x["time"] for x in rows), default=0)
    rest = datetime.fromtimestamp(first, timezone.utc) if len(rows) >= MONO_ROWS else None
    return Statement([i for x in rows if (i := _mono_item(x))], balance, rest)


# ---------------------------------------------------------------- both

async def business_accounts(bank: str, key: str) -> list[Account]:
    """Every account of the business the token opens, the hryvnia ones first."""
    try:
        found = await (_privat_accounts(key) if bank == "privat" else _mono_accounts(key))
    except (ArithmeticError, KeyError, TypeError, AttributeError):
        raise BankError(f"{NAME[bank]} відповів не так, як очікувалося")
    return sorted((a for a in found if not a.personal), key=lambda a: (CURRENCIES.index(a.currency), a.iban))


async def account_of(bank: str, key: str, digits: str) -> Account:
    """The hryvnia account of the business that ends with these digits."""
    tail = re.sub(r"[\s….]", "", digits).upper()
    if not re.fullmatch(r"(UA)?\d{4,29}", tail):
        raise BankError("Вкажіть IBAN або останні 4 цифри рахунку")
    try:
        found = [a for a in await (_privat_accounts(key) if bank == "privat" else _mono_accounts(key)) if a.iban.endswith(tail) and a.currency == "UAH"]
    except (ArithmeticError, KeyError, TypeError, AttributeError):
        raise BankError(f"{NAME[bank]} відповів не так, як очікувалося")
    business = [a for a in found if not a.personal]
    if found and not business:
        raise BankError("Це особиста картка, а не рахунок ФОП")
    if not business:
        raise BankError("Гривневого рахунку з такими цифрами немає")
    if len(business) > 1:
        raise BankError("Таких рахунків кілька: вкажіть IBAN повністю")
    return business[0]


def accounts_of(info: dict[str, Any]) -> list[dict[str, Any]]:
    """The connected accounts of a connection: {id, iban, currency, balance, till, part, askedAt}.

    A connection made before several accounts keeps its one account right in `info`."""
    if "accounts" in info:
        return info["accounts"]
    one = {k: info[k] for k in ("id", "iban", "balance", "till", "part") if k in info}
    return [{**one, "currency": "UAH"}] if one.get("iban") else []


async def statement(bank: str, key: str, account: dict[str, Any], since: datetime, till: datetime) -> Statement:
    try:
        return await (_privat if bank == "privat" else _mono)(key, account, since, till)
    except (ArithmeticError, AttributeError, KeyError, TypeError, ValueError) as e:
        # not a word of the answer: it is about the money of the company
        logger.warning("%s: an operation cannot be read, %s", bank, type(e).__name__)
        raise BankError(f"{NAME[bank]} відповів не так, як очікувалося")


def start_of(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=KYIV)
