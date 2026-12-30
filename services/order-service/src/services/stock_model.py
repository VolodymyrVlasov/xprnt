"""Pure rules of «Склад»; the same as admin-v2 features/stock/model.ts (tests/test_stock.py has the cases of its tests)."""
import math
import re
from typing import Any, Iterable, Mapping, Optional

UNIT = {"sheet": "арк", "pcs": "шт", "mp": "м.п."}
DOC_LABEL = {
    "receipt": "Надходження", "writeoff": "Списання", "order": "Замовлення", "close": "Закриття рулону",
    "count": "Переоблік", "transfer": "Переміщення",
}
FORMATS = {"320x450": "SRA3", "297x420": "A3", "210x297": "A4"}
Json = Mapping[str, Any]


def rounded(n: float, digits: int = 2) -> float:
    """Halves go up, as in the panel."""
    return math.floor(n * 10**digits + 0.5 + 1e-9) / 10**digits


def round_qty(n: float, unit: str) -> float:
    """metres have two decimals, sheets and pieces are whole"""
    return rounded(n, 2 if unit == "mp" else 0)


def valid_qty(n: float, unit: str) -> bool:
    return math.isfinite(n) and abs(round_qty(n, unit) - n) < 1e-9


def qty_text(n: float) -> str:
    """«4 250», «48,82», «−140»"""
    text = f"{abs(n):,.0f}" if float(n).is_integer() else f"{abs(n):,.2f}"
    return ("−" if n < 0 else "") + text.replace(",", "\u00a0").replace(".", ",")


def qty_unit(n: float, unit: str) -> str:
    return f"{qty_text(n)} {UNIT[unit]}"


def positions(n: int) -> str:
    last, tens = n % 10, n % 100
    word = "позиція" if last == 1 and tens != 11 else "позиції" if 2 <= last <= 4 and not 12 <= tens <= 14 else "позицій"
    return f"{n} {word}"


def parse_fact(text: str) -> Optional[float]:
    """«3*250+120» → 870; None — not a number"""
    s = re.sub(r"[xх×]", "*", re.sub(r"\s", "", text).replace(",", "."), flags=re.I)
    if not re.fullmatch(r"[0-9]+(\.[0-9]+)?([*+][0-9]+(\.[0-9]+)?)*", s):
        return None
    total = rounded(sum(math.prod(float(x) for x in part.split("*")) for part in s.split("+")))
    return total if total <= 10_000_000 else None


# ---------------------------------------------------------------- a line of a receipt

def line_qty(packs: float, per_pack: float) -> float:
    return rounded(packs * per_pack)


def price_from_sum(total: float, packs: float, per_pack: float, area_width: Optional[float]) -> Optional[float]:
    """₴ per unit of the stock, per m² for the materials priced by the area"""
    q = line_qty(packs, per_pack) * (1 if area_width is None else area_width / 1000)
    return rounded(total / q, 4) if q > 0 else None


# ---------------------------------------------------------------- a recognised document

def vat_factor(scan: Json) -> float:
    """what the price of the document is multiplied by: the cost is always with the VAT"""
    return 1 if scan["withVat"] else 1 + (scan["vatRate"] or 0) / 100


def scan_sum(line: Json, factor: float) -> Optional[float]:
    s = line["sum"] if line["sum"] is not None else None if line["price"] is None else line["qty"] * line["price"]
    return None if s is None else rounded(s * factor)


def _unit_kind(unit: str) -> str:
    u = re.sub(r"[\s.]", "", unit.lower())
    for kind, pattern in (
        ("pack", r"(пач|уп|кор|ящ|рул|набір)"), ("sheet", r"(арк|лист)"), ("pcs", r"шт"), ("m2", r"(м2|м²|квм)"),
        ("m", r"(м|мп|пм|погм)$"),
    ):
        if re.match(pattern, u):
            return kind
    return "other"


PACK = {
    "mp": r"[×xх*]\s*([0-9]+(?:[.,][0-9]+)?)\s*м(?![а-яіїєґ0-9²])",
    "sheet": r"([0-9]+)\s*(?:арк|лист)",
    "pcs": r"([0-9]+)\s*шт",
}


def pack_of(text: str, unit: str) -> Optional[float]:
    """what one pack holds, from the text of the row: «пач. 250 арк», «0,610×30 м», «кор. 36 шт»"""
    m = re.search(PACK[unit], text, re.I)
    return float(m[1].replace(",", ".")) if m else None


def from_scan(
    line: Json, unit: str, area_width: Optional[float], roll: bool, last_pack: Optional[float], factor: float,
    known: Optional[float] = None,
) -> tuple[dict[str, Any], bool]:
    """A row of the document in the units of the stock and whether it is sure; `known` — how many were in the pack the last time."""
    kind = _unit_kind(line["unit"])
    pack = known if known is not None else pack_of(line["text"], unit) or last_pack

    def done(packs: float, per_pack: float, sure: bool) -> tuple[dict[str, Any], bool]:
        total = scan_sum(line, factor)
        price = None if total is None else price_from_sum(total, packs, per_pack, area_width)
        qty = line_qty(packs, per_pack)
        return {"packs": packs, "perPack": per_pack, "price": price}, sure and qty > 0 and valid_qty(qty, unit)

    # rolls are often counted by pieces
    if kind == "pack" or (kind == "pcs" and roll):
        return done(line["qty"], pack or 0, pack is not None)
    right = kind == "m" or (kind == "m2" and area_width is not None) if unit == "mp" else unit == kind
    qty = rounded(line["qty"] / (area_width / 1000)) if kind == "m2" and area_width is not None else line["qty"]
    packs = qty / pack if pack else 0
    if packs >= 1 and float(packs).is_integer():
        return done(packs, pack, right)
    # the metres of several rolls cannot be told apart
    return done(1, qty, right and not roll)


def open_scan_lines(scan: Optional[Json], lines: Iterable[Json]) -> list[dict]:
    """rows of the document that still have no item"""
    if not scan:
        return []
    taken = {*scan["skipped"], *(x.get("scanId") for x in lines)}
    return [x for x in scan["lines"] if x["id"] not in taken]


def alias_text(text: str) -> str:
    return re.sub(r"[\W_]+", " ", text.lower()).strip()[:300]
