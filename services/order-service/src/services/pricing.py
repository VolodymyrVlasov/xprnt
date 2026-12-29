"""Prices of the nomenclature and of the options of machines; the same rules as admin-v2 features/nomenclature/pricing.ts
and features/equipment/pricing.ts (tests/test_pricing.py compares them).

    price of a position = ceil(costUah × mult ÷ round) × round — always UP
    price of an option  = ceil((costUah × mult + amortisation) ÷ round) × round
"""
import math
from typing import Any, Iterable, Mapping, Optional

TIERS = (1, 5, 10, 20, 40, 50, 100, 200, 400, 500, 1000)
# 6.05 × 4.1 ÷ 5 must not become 4.961000000000001 → 5
EPS = 1e-9
Fx = Mapping[str, float]


def cost_uah(value: float, currency: str, fx: Fx) -> float:
    return value * fx.get(currency, 1)


def tier_prices(cost: float, tiers: Iterable[Mapping[str, float]]) -> list[float]:
    return [max(0, math.ceil(cost * t["mult"] / t["round"] - EPS) * t["round"]) + 0.0 for t in tiers]


def amort_per_unit(cost: Optional[float], units: Optional[float], currency: str, fx: Fx) -> float:
    return cost * fx.get(currency, 1) / units if cost and units else 0


def _clean(x: float) -> float:
    """6.1000000000000005 → 6.1"""
    return math.floor(x * 1e6 + 0.5) / 1e6


def option_prices(option: Mapping[str, Any], amort: float, fx: Fx) -> list[float]:
    cost = cost_uah(option["cost"], option["currency"], fx)
    return [
        _clean(max(0, math.ceil((cost * mult + amort) / step - EPS) * step))
        for mult, step in zip(option["multipliers"], option["rounding"])
    ]
