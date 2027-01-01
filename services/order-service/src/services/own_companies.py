"""Requisites and tax rules of the own companies; the same as admin-v2 features/companies/model.ts.

Checked by Claude on 28.12.2026: the 2nd group of the single tax cannot pay VAT, legal entities may be only in the 3rd.
"""
import re

TAXES = {"fop": ("single2", "single3", "general"), "tov": ("single3", "general")}


# yearly income in minimal wages of 1 January (Податковий кодекс, п. 291.4); a new year is added when its budget is adopted
LIMIT_WAGES = {"single2": 834, "single3": 1167}
MIN_WAGE = {2026: 8647, 2027: 9546}


def income_limit(tax: str, year: int) -> int | None:
    return LIMIT_WAGES[tax] * MIN_WAGE[year] if tax in LIMIT_WAGES and year in MIN_WAGE else None


def iban_valid(s: str) -> bool:
    if not re.fullmatch(r"UA\d{27}", s):
        return False
    return int(f"{s[4:]}3010{s[2:4]}") % 97 == 1  # «UA» = 30 10


def edrpou_valid(code: str) -> bool:
    if not re.fullmatch(r"\d{8}", code):
        return False
    d = [int(x) for x in code]
    n = int(code)
    base = [1, 2, 3, 4, 5, 6, 7] if n < 30_000_000 or n > 60_000_000 else [7, 1, 2, 3, 4, 5, 6]
    c = sum(w * x for w, x in zip(base, d)) % 11
    if c == 10:
        c = sum((w + 2) * x for w, x in zip(base, d)) % 11 % 10
    return c == d[7]


def rnokpp_valid(code: str) -> bool:
    if not re.fullmatch(r"\d{10}", code):
        return False
    d = [int(x) for x in code]
    return sum(w * x for w, x in zip([-1, 5, 7, 9, 4, 6, 10, 5, 7], d)) % 11 % 10 == d[9]


def company_error(c) -> str | None:
    """The first wrong value; what is empty is not an error."""
    fop = c.form == "fop"
    if not c.name:
        return "Вкажіть ПІБ" if fop else "Вкажіть назву"
    if c.code and not (rnokpp_valid(c.code) if fop else edrpou_valid(c.code)):
        return f"Перевірте {'РНОКПП' if fop else 'ЄДРПОУ'}"
    if c.vat and c.vat_code and not re.fullmatch(r"\d{10}|\d{12}" if fop else r"\d{12}", c.vat_code):
        return f"ІПН: {'10 або 12 цифр' if fop else '12 цифр'}"
    if not all(iban_valid(a.iban) for a in c.accounts):
        return "Перевірте IBAN"
    if len({(a.iban, a.currency) for a in c.accounts}) != len(c.accounts):
        return "Такий рахунок уже є"
    if any(sum(a.is_main for a in c.accounts if a.currency == cur) != 1 for cur in {a.currency for a in c.accounts}):
        return "Виберіть основний рахунок у кожній валюті"
    return None


def by_preference(accounts: list[dict]) -> list[dict]:
    """The accounts as the documents offer them: the hryvnia ones first, in a currency the main one first."""
    order = ("UAH", "EUR", "USD")
    return sorted(accounts, key=lambda a: (order.index(a.get("currency") or "UAH"), not a["isMain"]))


def normalize(c) -> None:
    """The change of the form or the tax drops what the new one does not allow."""
    if c.tax not in TAXES[c.form]:
        c.tax = "single3"
    c.vat = c.vat and c.tax != "single2"
    if not c.vat:
        c.vat_code = ""
    if c.form == "fop":
        c.director = ""
    for a in c.accounts:
        a.iban = re.sub(r"\s", "", a.iban).upper()
