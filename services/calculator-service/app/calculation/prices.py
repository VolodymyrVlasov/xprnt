"""Sale prices of nomenclature items and equipment options.

Port of admin-v2 features/nomenclature/pricing.ts, features/equipment/pricing.ts and features/nomenclature/drying.ts.

    item     price = ceil(costUah × mult ÷ round) × round
    option   price = ceil((costUah × mult + amortisation) ÷ round) × round

Always up. Amortisation is added after the multiplier and is never shown on its own.
"""
from typing import Mapping, Optional, Sequence

from app.calculation.values import js_ceil, js_round

TIERS = (1, 5, 10, 20, 40, 50, 100, 200, 400, 500, 1000)

#: float noise guard: 6.05 × 4.1 ÷ 5 must not become 4.961000000000001 → 5
_EPS = 1e-9


def tier_index(quantity: float) -> int:
    """the tier a quantity falls into, in the unit of the item; below 1: the first one"""
    return max([i for i, t in enumerate(TIERS) if quantity >= t], default=0)


def cost_uah(value: float, currency: str, fx: Mapping[str, float]) -> float:
    return value * fx.get(currency, 1)


def _up(x: float, step: float) -> float:
    step = step if step > 0 else 1
    return max(0.0, js_ceil(x / step - _EPS) * step)


def item_price(cost: float, mult: float, rounding: float) -> float:
    return _up(cost * mult, rounding)


def item_prices(cost: float, tiers: Sequence[tuple[float, float]]) -> list[float]:
    """`tiers`: 11 pairs of a multiplier and a price step"""
    return [item_price(cost, mult, rounding) for mult, rounding in tiers]


def amort_per_unit(cost: Optional[float], units: Optional[float], currency: str, fx: Mapping[str, float]) -> float:
    if not cost or not units or units <= 0:
        return 0.0
    return cost * fx.get(currency, 1) / units


def option_price(cost: float, mult: float, rounding: float, amort: float) -> float:
    return js_round(_up(cost * mult + amort, rounding) * 1e6) / 1e6


def option_prices(cost: float, multipliers: Sequence[float], rounding: Sequence[float], amort: float) -> list[float]:
    """a missing multiplier or step is 1"""
    at = lambda xs, i: xs[i] if i < len(xs) else 1  # noqa: E731
    return [option_price(cost, at(multipliers, i), at(rounding, i), amort) for i in range(len(TIERS))]


def margin(price: float, cost: float, amort: float = 0) -> float:
    """(price − cost) ÷ price; 0 when the price is 0"""
    return (price - cost - amort) / price if price > 0 else 0.0


def k_roll(length_mm: float, waste_mm: float) -> float:
    """roll length ÷ (roll length − waste per roll): 30 m, 750 mm → 1.0256"""
    if length_mm <= 0 or waste_mm <= 0 or waste_mm >= length_mm:
        return 1.0
    return length_mm / (length_mm - waste_mm)


def sheet_units(length_mm: float, length_units: Sequence[tuple[float, float]]) -> Optional[float]:
    """Clicks of one side by the sheet length: `length_units` are pairs «up to, mm» and clicks.
    No rows: 1; longer than the last row: None, the machine cannot take the sheet."""
    if not length_units:
        return 1.0
    return next((units for limit, units in sorted(length_units, key=lambda x: x[0]) if length_mm <= limit), None)


def product_dry_hours(material: float, coatings: Sequence[float]) -> float:
    """«Відлежування перед постобробкою»: the longest of the material and its coatings"""
    return max(0, material, *coatings)


