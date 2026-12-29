"""Prices the result of the code: done by the system, not by the code (specs/16-cnst-formulas.md, «Дві задачі»).

Port of admin-v2 lib/calculation/pricing.ts. For every field of `result` whose name is a parameter or an extra
item and whose value is above 0: tier by the quantity in the unit of the item → price → cost → sum.
Other fields are informational. Rows of one list may share a tier by the sum of the list (T-shirts of one
size table); the same item in several rows (two holes) shares the tier of its own sum.
"""
import math
from dataclasses import dataclass
from typing import Any, Optional, Sequence, Union

from app.calculation.interpreter import plain
from app.calculation.methods import price_at
from app.calculation.prices import TIERS, tier_index
from app.calculation.values import CalcError, Obj, drop_noise, is_number, js_keys, js_sum, json_number, number_text, round2


@dataclass(frozen=True)
class Priceable:
    label: str
    unit: str
    #: 11 tier prices
    prices: Sequence[float]
    #: nomenclature item: the same item in several rows of a list has the same key
    item_id: Optional[int] = None
    #: the operation of the workshop behind the price: a machine option or a nomenclature group
    op: Optional[str] = None


@dataclass(frozen=True)
class PriceList:
    """rows of a list, matched by index"""

    items: Sequence[Optional[Priceable]]
    shared_tier: bool = False


@dataclass(frozen=True)
class PriceGroup:
    """a part of a booklet"""

    fields: "PriceMap"


@dataclass(frozen=True)
class PriceGroups:
    """a list of parts (inserts), matched by index"""

    items: Sequence[PriceGroup]


#: Field name → what prices it. None: the name is a parameter, but nothing is selected, so a quantity is an error
PriceMap = dict[str, Union[Priceable, PriceList, PriceGroup, PriceGroups, None]]
Row = dict[str, Any]


def check_numbers(result: Obj, field_lines: dict[str, int]) -> None:
    """every number of the result must be finite and not negative"""

    def walk(v: Any, path: str, line: int) -> None:
        if is_number(v):
            if not math.isfinite(v):
                raise CalcError(f"Нечислове значення {path}: {number_text(v)}", line)
            if v < 0:
                raise CalcError(f"Відʼємне значення {path}: {number_text(drop_noise(v))}", line)
        elif isinstance(v, list):
            for i, x in enumerate(v):
                walk(x, f"{path}[{i}]", line)
        elif isinstance(v, Obj):
            for k in js_keys(v):
                walk(v[k], f"{path}.{k}", line)

    for k in js_keys(result):
        walk(result[k], f"result.{k}", field_lines.get(k, 1))


def _item_row(field: str, quantity: float, p: Priceable, tier_quantity: float) -> Row:
    row: Row = {"field": field, "label": p.label, "qty": 0, "value": 0, "unit": p.unit, "tier": None, "price": None, "cost": None, "priced": False}
    if quantity <= 0:
        return row
    price = price_at(p.prices, tier_quantity)
    qty = json_number(drop_noise(quantity))
    row.update(qty=qty, value=qty, tier=TIERS[tier_index(tier_quantity)], price=json_number(price), cost=json_number(round2(quantity * price)), priced=True)
    if p.op:
        row["op"] = p.op
    if p.item_id is not None:
        row["itemId"] = p.item_id
    return row


def _info_row(field: str, v: Any) -> Row:
    qty = json_number(drop_noise(v)) if is_number(v) else None
    return {"field": field, "label": None, "qty": qty, "value": plain(v) if qty is None else qty, "unit": None, "tier": None, "price": None, "cost": None, "priced": False}


def _positive(v: Any) -> bool:
    if is_number(v):
        return v > 0
    return any(_positive(x) for x in (v if isinstance(v, list) else v.values() if isinstance(v, Obj) else ()))


class _Pricer:
    def __init__(self, field_lines: dict[str, int]):
        self.field_lines = field_lines
        self.rows: list[Row] = []

    def price(self, result: Obj, prices: PriceMap, prefix: str = "", part_line: Optional[int] = None) -> None:
        for key in js_keys(result):
            v = result[key]
            field = prefix + key
            line = part_line or self.field_lines.get(key, 1)
            p = prices.get(key)
            if p is None:
                # a parameter that is not selected: only zeros and empty values
                if key in prices and _positive(v):
                    raise _not_selected(field, line)
                self.rows.append(_info_row(field, v))
            elif isinstance(p, Priceable):
                if not is_number(v):
                    raise CalcError(f"result.{field} — має бути числом", line)
                self.rows.append(_item_row(field, v, p, v))
            elif isinstance(p, PriceGroup):
                if not isinstance(v, Obj):
                    raise CalcError(f"result.{field} — має бути обʼєктом", line)
                self.price(v, p.fields, f"{field}.", line)
            elif not isinstance(v, list):
                raise CalcError(f"result.{field} — має бути масивом", line)
            elif isinstance(p, PriceList):
                self.price_list(v, p, field, line)
            else:
                for i, x in enumerate(v):
                    if not isinstance(x, Obj):
                        raise CalcError(f"result.{field}[{i}] — має бути обʼєктом", line)
                    if i >= len(p.items):
                        raise _not_selected(f"{field}[{i}]", line)
                    self.price(x, p.items[i].fields, f"{field}[{i}].", line)

    def price_list(self, v: list, p: PriceList, field: str, line: int) -> None:
        if not v:
            self.rows.append(_info_row(field, v))
        for i, x in enumerate(v):
            if not is_number(x):
                raise CalcError(f"result.{field}[{i}] — має бути числом", line)
        # what every item takes in all its rows
        by_item: dict[int, float] = {}
        for x, item in zip(v, p.items):
            if item and item.item_id is not None:
                by_item[item.item_id] = by_item.get(item.item_id, 0) + x
        for i, x in enumerate(v):
            item = p.items[i] if i < len(p.items) else None
            if not item:
                if x > 0:
                    raise _not_selected(f"{field}[{i}]", line)
                self.rows.append(_info_row(f"{field}[{i}]", x))
                continue
            same = x if item.item_id is None else by_item[item.item_id]
            self.rows.append(_item_row(f"{field}[{i}]", x, item, js_sum(v) if p.shared_tier else same))


def _not_selected(field: str, line: int) -> CalcError:
    return CalcError(f"Кількість для параметра, який не вибрано: result.{field}", line)


def price_result(result: Obj, prices: PriceMap, field_lines: dict[str, int]) -> tuple[list[Row], float]:
    pricer = _Pricer(field_lines)
    pricer.price(result, prices)
    total = round2(js_sum(r["cost"] or 0 for r in pricer.rows))
    if not math.isfinite(total):
        raise CalcError("Сума завелика", 1)
    return pricer.rows, total
