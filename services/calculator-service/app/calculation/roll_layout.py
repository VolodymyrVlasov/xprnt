"""Layout on a roll. Port of admin-v2 features/nomenclature/rollLayout.ts.

Items lie edge to edge in rows across the roll, in two orientations:
  A  the long side across, a row is `short` long
  B  the short side across, a row is `long` long
All numbers of rows A and B that cover the quantity are tried, the shortest layout wins (a tie: fewer rows).
"""
import math
from dataclasses import dataclass

from app.calculation.prices import k_roll
from app.calculation.values import CalcError

#: more rows than any real order needs; keeps a wrong quantity from blocking the service
_MAX_ROWS = 200_000


@dataclass(frozen=True)
class RollParams:
    side_margin_mm: float = 0
    layout_margin_mm: float = 0
    load_mm: float = 0
    roll_waste_mm: float = 0
    #: for the roll waste coefficient
    length_m: float = 0


@dataclass(frozen=True)
class RollLayout:
    fits: bool
    rows_a: int
    rows_b: int
    per_row_a: int
    per_row_b: int
    layout_length_mm: float
    session_length_mm: float
    #: width × session × roll waste, m²
    area_m2: float


def roll_layout(width: float, params: RollParams, w: float, h: float, quantity: float) -> RollLayout:
    long, short = max(w, h), min(w, h)
    usable = width - 2 * params.side_margin_mm
    per_a = math.floor(usable / long) if long > 0 and usable > 0 else 0
    per_b = math.floor(usable / short) if short > 0 and usable > 0 else 0
    if not per_a and not per_b:
        return RollLayout(False, 0, 0, per_a, per_b, 0, 0, 0)

    need = max(0, math.ceil(quantity))
    if need > _MAX_ROWS * (per_a or per_b):
        raise CalcError("Завелика кількість для розкладки на рулоні")
    best: tuple[float, int, int] | None = None
    if per_a:
        for a in range(math.ceil(need / per_a) + 1):
            rest = need - a * per_a
            if rest > 0 and not per_b:
                continue
            # the fewest rows B that cover the rest
            b = math.ceil(rest / per_b) if rest > 0 else 0
            length = a * short + b * long
            if best is None or length < best[0] or (length == best[0] and a + b < best[1] + best[2]):
                best = (length, a, b)
    else:
        b = math.ceil(need / per_b)
        best = (b * long, 0, b)
    assert best is not None
    layout = best[0] + params.layout_margin_mm
    session = layout + params.load_mm
    k = k_roll(params.length_m * 1000, params.roll_waste_mm)
    return RollLayout(True, best[1], best[2], per_a, per_b, layout, session, width * session * k / 1e6)
