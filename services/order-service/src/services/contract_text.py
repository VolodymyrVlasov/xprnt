"""Terms and texts of the contracts and of the public offer: no base here, only rules.

The same as admin-v2 features/contracts/model.ts: serverTexts.test.ts there and tests/test_contracts.py here compare both
with one file. The first texts are in contract_texts.json; a lawyer has not checked them yet, so they are not to be reworded.
"""
import json
import re
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Iterable, Optional

from src.services.order_base import day_text, money_text

TEXTS: dict[str, Any] = json.loads((Path(__file__).parent.parent / "contract_texts.json").read_text(encoding="utf-8"))
VARS: dict[str, list[str]] = TEXTS["vars"]
VAR_LABEL: dict[str, str] = TEXTS["varLabels"]

PAY_LABEL = {
    "prepay": "Передоплата 100 %", "deferral": "Відстрочка", "period": "Рахунок за період", "sum": "Рахунок за сумою",
    "parts": "Частинами",
}
DEFAULT_PAY = {"kind": "period", "days": 5, "every": "month", "amount": 40_000, "advance": 50}
END_REASON = {
    "expired": "Закінчився строк", "agreed": "За згодою сторін", "debt": "Порушення оплати", "new": "Новий договір",
}


def plural(n: int, one: str, few: str, many: str) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return one
    return few if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else many


def whole_text(value: Any) -> str:
    """«40 000», with spaces that do not break the line."""
    return f"{int(value + 0.5):,}".replace(",", "\u00a0")


def whole_money(value: Any) -> str:
    return f"{whole_text(float(value))}\u00a0₴"


# ---------------------------------------------------------------- terms

def pay_sub(p: dict) -> str:
    calendar = f"{p['days']} {plural(p['days'], 'день', 'дні', 'днів')}"
    work = f"{p['days']} {plural(p['days'], 'робочий день', 'робочі дні', 'робочих днів')}"
    return {
        "prepay": "",
        "deferral": f"{calendar} після отримання",
        "period": f"{'місяць' if p['every'] == 'month' else 'два тижні'} · {work}",
        "sum": f"від {whole_money(p['amount'])} · {work}",
        "parts": f"{p['advance']} % наперед",
    }[p["kind"]]


def pay_text(p: dict) -> str:
    return " · ".join(x for x in (PAY_LABEL[p["kind"]], pay_sub(p)) if x)


def rule_of(p: dict) -> Optional[dict]:
    """The condition of the super-order; the other kinds pay every order on its own."""
    if p["kind"] == "period":
        return {"kind": "period", "every": p["every"]}
    return {"kind": "sum", "amount": p["amount"]} if p["kind"] == "sum" else None


def terms_error(t: dict, day: str) -> Optional[str]:
    p = t["pay"]
    if p["kind"] in ("deferral", "period", "sum") and not 1 <= p["days"] <= 180:
        return "Днів на оплату: від 1 до 180"
    if p["kind"] == "sum" and p["amount"] <= 0:
        return "Вкажіть суму для рахунку"
    if p["kind"] == "parts" and not 1 <= p["advance"] <= 99:
        return "Наперед: від 1 до 99 %"
    if p["kind"] != "prepay" and t["limit"] <= 0:
        return "Вкажіть ліміт боргу"
    if p["kind"] == "sum" and t["limit"] < p["amount"]:
        return "Ліміт боргу менший за суму рахунку"
    if not t["until"]:
        return "Вкажіть строк дії"
    return None if t["until"] > day else "Строк дії раніший за дату договору"


def _year_later(day: date) -> date:
    try:
        return day.replace(year=day.year + 1)
    except ValueError:
        return day.replace(year=day.year + 1, day=28)


def terms_on(c: dict, day: str) -> dict:
    """Valid on this day; `c` — {state, terms, prolong, end, addenda}. A contract that is prolonged moves its end by a year."""
    signed = [a for a in c["addenda"] if a["state"] == "signed" and a["from"] <= day]
    t = max(signed, key=lambda a: (a["from"], a["number"]))["terms"] if signed else c["terms"]
    if not c["prolong"] or c["state"] != "signed":
        return t
    until = date.fromisoformat(t["until"])
    while until.isoformat() < day:
        until = _year_later(until)
    return {**t, "until": until.isoformat()}


def state_on(c: dict, day: str, remind_days: int) -> str:
    """draft, sent, signed, soon — signed and ends in a while, ended."""
    if c["state"] != "signed":
        return c["state"]
    until = terms_on(c, day)["until"]
    if (c["end"] and c["end"]["date"] <= day) or until < day:
        return "ended"
    soon = (date.fromisoformat(day) + timedelta(days=remind_days)).isoformat()
    return "soon" if not c["prolong"] and until <= soon else "signed"


def parse_number(n: str) -> Optional[tuple[int, int]]:
    """«22/2026» → (2026, 22)"""
    m = re.fullmatch(r"([0-9]{1,4})/([0-9]{4})", n)
    return (int(m[2]), int(m[1])) if m else None


def next_number(used: Iterable[str], year: int) -> str:
    last = max((x[1] for n in used if (x := parse_number(n)) and x[0] == year), default=0)
    return f"{last + 1:02d}/{year}"


# ---------------------------------------------------------------- text

# the clauses about the payment: one set for each kind, put in place of {payment_terms}
PAY_CLAUSES = {
    "prepay": ["Покупець сплачує 100 % вартості кожного замовлення до початку його виконання."],
    "deferral": ["Покупець сплачує кожне замовлення протягом {pay_days} з дня отримання товару."],
    "period": [
        "Продавець виставляє один рахунок за всі замовлення за {period}.",
        "Покупець сплачує рахунок протягом {pay_days} з дня його отримання.",
    ],
    "sum": [
        "Продавець виставляє один рахунок, коли вартість неоплачених замовлень досягне {invoice_sum} грн.",
        "Покупець сплачує рахунок протягом {pay_days} з дня його отримання.",
    ],
    "parts": ["Покупець сплачує {advance} % вартості замовлення до початку його виконання, решту — до отримання товару."],
}


def term_values(t: dict, prolong: bool) -> dict[str, str]:
    p = t["pay"]
    kind = ("календарного", "календарних") if p["kind"] == "deferral" else ("робочого", "робочих")
    n = p["days"]
    return {
        "pay_days": f"{n} {plural(n, kind[0], kind[1], kind[1])} {plural(n, 'дня', 'днів', 'днів')}",
        "period": "календарний місяць" if p["every"] == "month" else "два тижні",
        "invoice_sum": whole_text(p["amount"]),
        "advance": str(p["advance"]),
        "limit": whole_text(t["limit"]),
        "end_date": day_text(date.fromisoformat(t["until"])),
        "prolong_text": (
            "Він продовжується на наступний рік, якщо жодна сторона не повідомила про припинення за 30 днів до закінчення."
            if prolong else ""
        ),
    }


_TOKEN = re.compile(r"\{([A-Za-z0-9_]+)\}|\[([^\[\]]+)\]")
Piece = dict[str, str]


def pieces(text: str, values: dict[str, str], deep: bool = False) -> list[Piece]:
    """A value may have places of its own: «підписує [директор]»."""
    out: list[Piece] = []
    at = 0
    for m in _TOKEN.finditer(text):
        if m.start() > at:
            out.append({"kind": "text", "text": text[at:m.start()]})
        if m[2]:
            out.append({"kind": "gap", "text": f"[{m[2]}]"})
        elif m[1] in values and not deep:
            out += pieces(values[m[1]], values, True)
        else:
            out.append({"kind": "var", "text": VAR_LABEL.get(m[1], f"{{{m[1]}}}")})
        at = m.end()
    if at < len(text):
        out.append({"kind": "text", "text": text[at:]})
    return out


def build_sheet(
    title: str, sections: list[dict], values: dict[str, str], preamble: str = "", pay: Optional[dict] = None,
    city: Optional[str] = None, day: Optional[str] = None, signers: Optional[list[str]] = None,
) -> dict[str, Any]:
    def clauses(own: list[str]) -> list[str]:
        full = [x for c in own for x in (PAY_CLAUSES[pay["kind"]] if pay and c.strip() == "{payment_terms}" else [c])]
        # without a limit of the debt there is nothing to say about it
        return [c for c in full if c.strip() and not (pay and pay["kind"] == "prepay" and "{limit}" in c)]

    return {
        "title": pieces(title, values), "city": city, "date": day, "preamble": pieces(preamble, values),
        "sections": [{"title": s["title"], "clauses": [pieces(c, values) for c in clauses(s["clauses"])]} for s in sections],
        "signers": signers,
    }


def places(sections: list[dict]) -> list[str]:
    """Places nobody has filled."""
    return [m for s in sections for c in (s["title"], *s["clauses"]) for m in re.findall(r"\[[^\[\]]+\]", c)]


def unknown_vars(sections: list[dict], kind: str) -> list[str]:
    found = [v for s in sections for c in s["clauses"] for v in re.findall(r"\{([^{}]*)\}", c)]
    return [v for v in dict.fromkeys(found) if v not in VARS[kind]]


# everything is a sale of goods (Володимир, 28.12.2026): the text says nothing of services or works
_SERVICE = re.compile(
    r"(?<![^\W\d_])(послуг(?:ами|ам|ах|ою|а|и|у)?|робіт|робот(?:ами|ам|ах|ою|а|и|і|у))(?![^\W\d_])", re.I
)


def service_words(sections: list[dict], title: str = "") -> list[str]:
    texts = [title, *(x for s in sections for x in (s["title"], *s["clauses"]))]
    return list(dict.fromkeys(m.lower() for t in texts for m in _SERVICE.findall(t)))


def words_error(words: list[str]) -> str:
    return f"У тексті є слова: {', '.join(words)}. Усе є продажем товару"


def text_problems(sections: list[dict], title: str, kind: str) -> list[dict[str, str]]:
    """Why the text cannot be sent."""
    words, unknown, open_ = service_words(sections, title), unknown_vars(sections, kind), len(places(sections))
    return [
        *([{"kind": "places", "text": f"Не заповнено місць: {open_}"}] if open_ else []),
        *([{"kind": "words", "text": words_error(words)}] if words else []),
        *([{"kind": "places", "text": f"Невідоме поле {{{unknown[0]}}}"}] if unknown else []),
    ]


def limit_text(debt: Any, limit: Any) -> str:
    return f"Борг {money_text(debt)} понад ліміт {whole_money(limit)}"
