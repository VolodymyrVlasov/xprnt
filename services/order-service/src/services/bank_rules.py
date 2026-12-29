"""What is read from the text of a bank operation; the same as admin-v2 features/money/model.ts and mocks/moneyStore.ts."""
import re
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Optional

from src.services.access import aware
from src.services.order_base import cents
from src.services.staff import KYIV

# monobank pays out the phone terminal together with monopay
PAID_BY = {"liqpay": ("liqpay",), "monopay": ("monopay", "card")}
PARTY = {
    "liqpay": re.compile(r"liq\s?pay|відшкодування[^.]*еквайринг", re.I),
    "monopay": re.compile(r"mono\s?pay|plata by mono", re.I),
}
# Latin W, O and the Cyrillic О look the same on a phone; a word before the letter means it is not a number of ours
_NUMBER = re.compile(r"(?<![^\W_])(W|O|О|ЗВ|РФ)[\s№-]*(\d{4,5})(?!\d)")
_FEE = re.compile(r"коміс[^\d]{0,12}(\d[\d\s\u00a0]*(?:[.,]\d{1,2})?)", re.I)


def numbers_in(purpose: str) -> list[str]:
    """«Оплата за W 2481», «рах. O-0941» → numbers of our documents."""
    found = (f"{'O' if a == 'О' else a}-{n}" for a, n in _NUMBER.findall(purpose.upper()))
    return list(dict.fromkeys(found))


def fee_in(purpose: str) -> Optional[Decimal]:
    """«комісія 72,90» of a payout; None — the bank has not written it."""
    m = _FEE.search(purpose)
    return cents(re.sub(r"[\s\u00a0]", "", m[1]).replace(",", ".")) if m else None


def day_of(at: datetime) -> date:
    return aware(at).astimezone(KYIV).date()


def payout_day(purpose: str, at: datetime) -> date:
    """«за 24.11.2026», otherwise the day before the money came."""
    if m := re.search(r"(\d{2})\.(\d{2})\.(\d{4})", purpose):
        try:
            return date(int(m[3]), int(m[2]), int(m[1]))
        except ValueError:
            pass
    return day_of(at) - timedelta(days=1)


def party_key(name: str) -> str:
    return re.sub(r"[«»\"'ʼ’]", "", name.lower()).strip()


def iban_key(iban: Optional[str]) -> str:
    return re.sub(r"\s", "", iban or "").upper()
