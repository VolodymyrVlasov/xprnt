"""Methods of the calculation code (specs/16-cnst-formulas.md, «Методи»). Port of admin-v2 lib/calculation/methods.ts.

Objects passed to the code carry only what the code may read. What the methods need besides that
(length units of the machine, roll waste, tier prices) is in `Obj.meta`.
"""
import math
from dataclasses import dataclass
from typing import Any, Callable, Optional, Sequence

from app.calculation.prices import k_roll, sheet_units, tier_index
from app.calculation.roll_layout import RollParams, roll_layout
from app.calculation.values import CalcError, Obj, is_number, js_ceil, number_text

Methods = dict[str, tuple[Callable[..., Any], int]]


@dataclass(frozen=True)
class Meta:
    #: print option: «Одиниць за довжиною аркуша» of its machine, pairs «up to, mm» and clicks
    length_units: Sequence[tuple[float, float]] = ()
    #: roll material: waste parameters of its group or item
    roll: Optional[RollParams] = None
    #: item or option: 11 tier prices
    prices: Optional[Sequence[float]] = None


_NO_META = Meta()


def _num(v: Any, method: str, arg: str) -> float:
    if not is_number(v) or not math.isfinite(v):
        raise CalcError(f"{method}: {arg} — має бути числом")
    return v


def _obj(v: Any, method: str, arg: str) -> Obj:
    if not isinstance(v, Obj):
        raise CalcError(f"{method}: {arg} не вибрано")
    return v


def _meta(o: Obj) -> Meta:
    return o.meta or _NO_META


@dataclass(frozen=True)
class Placement:
    """Items on a sheet: columns × rows; w × h is the item as it lies on the sheet, it may be turned by 90°"""

    cols: int
    rows: int
    w: float
    h: float


def _fit(usable: float, size: float, gap: float) -> int:
    """items along one side: n items and n − 1 gaps"""
    return math.floor((usable + gap) / (size + gap)) if size > 0 and usable >= size else 0


def place_on_sheet(w: float, h: float, sheet_w: float, sheet_h: float, gap: float, margin: float, rotate: bool) -> Placement:
    """The better of the two orientations; only the given one when rotating is not allowed."""
    uw = sheet_w - 2 * margin
    uh = sheet_h - 2 * margin
    a = Placement(_fit(uw, w, gap), _fit(uh, h, gap), w, h)
    if not rotate:
        return a
    b = Placement(_fit(uw, h, gap), _fit(uh, w, gap), h, w)
    return b if b.cols * b.rows > a.cols * a.rows else a


def place_grid(w: float, h: float, sheet_w: float, sheet_h: float, bleed: float, margin: float, rotate: bool) -> Placement:
    """Items side by side share one cut line, the bleed is only around the whole block."""
    return place_on_sheet(w, h, sheet_w, sheet_h, 0, margin + bleed, rotate)


def contour(width: float, height: float, diameter: float, radius: float) -> float:
    """Contour of one item, m: a circle by the diameter, otherwise a rectangle with rounded corners"""
    if diameter > 0:
        return math.pi * diameter / 1000
    r = max(0, min(radius, width / 2, height / 2))
    return (2 * (width + height) - 8 * r + 2 * math.pi * r) / 1000


def _rows_length(roll_width: float, roll: RollParams, w: float, h: float, amount: float, rotate: bool) -> Optional[float]:
    """Rows of one size on a roll, mm; None: the item is wider than the roll"""
    if rotate:
        layout = roll_layout(roll_width, RollParams(side_margin_mm=roll.side_margin_mm), w, h, amount)
        return layout.layout_length_mm if layout.fits else None
    per_row = math.floor((roll_width - 2 * roll.side_margin_mm) / w) if w > 0 else 0
    return js_ceil(max(0, amount) / per_row) * h if per_row > 0 else None


def real_methods(rotate: bool) -> Methods:
    """`rotate`: may an item lie on the sheet or the roll turned by 90°"""

    def roll_of(material: Obj, method: str) -> RollParams:
        roll = _meta(material).roll
        if not roll:
            raise CalcError(f"{method}: {material.get('name', 'матеріал')} — не рулонний матеріал")
        return roll

    def with_waste(rows_mm: float, roll: RollParams) -> float:
        """metres with the layout margin, the load and the roll waste"""
        return (rows_mm + roll.layout_margin_mm + roll.load_mm) * k_roll(roll.length_m * 1000, roll.roll_waste_mm) / 1000

    def items_per_sheet(width: Any, height: Any, material: Any, gap: Any, margin: Any) -> float:
        me = "itemsPerSheet"
        m = _obj(material, me, "матеріал")
        p = place_on_sheet(
            _num(width, me, "ширина"),
            _num(height, me, "висота"),
            _num(m.get("width"), me, "material.width"),
            _num(m.get("height"), me, "material.height"),
            _num(gap, me, "gap"),
            _num(margin, me, "margin"),
            rotate,
        )
        return float(p.cols * p.rows)

    def grid_per_sheet(width: Any, height: Any, material: Any, bleed: Any, margin: Any) -> Obj:
        me = "gridPerSheet"
        m = _obj(material, me, "матеріал")
        g = place_grid(
            _num(width, me, "ширина"),
            _num(height, me, "висота"),
            _num(m.get("width"), me, "material.width"),
            _num(m.get("height"), me, "material.height"),
            _num(bleed, me, "bleed"),
            _num(margin, me, "margin"),
            rotate,
        )
        return Obj(columns=float(g.cols), rows=float(g.rows), width=g.w, height=g.h)

    def clicks_per_sheet(print_: Any, material: Any) -> float:
        me = "clicksPerSheet"
        p = _obj(print_, me, "друк")
        m = _obj(material, me, "матеріал")
        length = max(_num(m.get("width"), me, "material.width"), _num(m.get("height"), me, "material.height"))
        units = sheet_units(length, _meta(p).length_units)
        if units is None:
            raise CalcError(f"{me}: аркуш {number_text(length)} мм задовгий для «{p.get('name')}»")
        return _num(p.get("sides"), me, "print.sides") * units

    def contour_length(width: Any, height: Any, diameter: Any, radius: Any) -> float:
        me = "contourLength"
        return contour(_num(width, me, "ширина"), _num(height, me, "висота"), _num(diameter, me, "діаметр"), _num(radius, me, "радіус"))

    def rows(me: str, m: Obj, roll: RollParams, w: float, h: float, amount: float) -> float:
        width = _num(m.get("width"), me, "material.width")
        length = _rows_length(width, roll, w, h, amount, rotate)
        if length is None:
            raise CalcError(f"{me}: {number_text(w)} × {number_text(h)} мм не вміщається в рулон {number_text(width)} мм")
        return length

    def roll_length(material: Any, width: Any, height: Any, amount: Any) -> float:
        me = "rollLength"
        m = _obj(material, me, "матеріал")
        roll = roll_of(m, me)
        return with_waste(rows(me, m, roll, _num(width, me, "ширина"), _num(height, me, "висота"), _num(amount, me, "кількість")), roll)

    def roll_length_mixed(material: Any, places: Any, amount: Any) -> float:
        me = "rollLengthMixed"
        m = _obj(material, me, "матеріал")
        roll = roll_of(m, me)
        if not isinstance(places, list):
            raise CalcError(f"{me}: places — має бути масивом")
        quantity = _num(amount, me, "кількість")
        total = 0.0
        for x in places:
            place = _obj(x, me, "положення")
            total += rows(me, m, roll, _num(place.get("width"), me, "place.width"), _num(place.get("height"), me, "place.height"), quantity)
        return with_waste(total, roll) if places else 0.0

    def get_price(item: Any, amount: Any) -> float:
        me = "getPrice"
        it = _obj(item, me, "позицію")
        prices = _meta(it).prices
        if prices is None:
            raise CalcError(f"{me}: немає цін для «{it.get('name', 'позиції')}»")
        return float(price_at(prices, _num(amount, me, "кількість")))

    return {
        "itemsPerSheet": (items_per_sheet, 5),
        "gridPerSheet": (grid_per_sheet, 5),
        "clicksPerSheet": (clicks_per_sheet, 2),
        "contourLength": (contour_length, 4),
        "rollLength": (roll_length, 4),
        "rollLengthMixed": (roll_length_mixed, 3),
        "getPrice": (get_price, 2),
    }


def price_at(prices: Sequence[float], quantity: float) -> float:
    i = tier_index(quantity)
    return prices[i] if i < len(prices) else 0


#: reserved in the code
METHOD_NAMES = tuple(real_methods(True))
