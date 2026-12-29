"""The port gives the same answers as the calculator of admin-v2, field by field.

tests/golden/*.json are written by tools/golden.test.ts from the code of admin-v2. After a deliberate change
of the formulas there, write them again; never edit them by hand.
"""
import json
import math
from pathlib import Path

import pytest

from app.calculation.interpreter import RunOptions, plain, run_code
from app.calculation.prices import amort_per_unit, item_prices, option_prices, sheet_units
from app.calculation.roll_layout import RollParams, roll_layout
from app.calculation.values import CalcError, is_number, number_text
from app.products.models import CalcValues, Product, Sources
from app.products.plan import respond

GOLDEN = Path(__file__).parent / "golden"


def _load(name):
    return json.loads((GOLDEN / f"{name}.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def sources():
    return Sources.model_validate(_load("sources"))


CASES: dict[str, list] = {}
for c in _load("cases"):
    CASES.setdefault(c["product"], []).append(c)
PRODUCTS = {p["id"]: p for p in _load("products")}


@pytest.mark.parametrize("product", CASES)
def test_product(product, sources):
    p = Product.model_validate(PRODUCTS[product])
    for c in CASES[product]:
        got = respond(p, CalcValues.model_validate(c["values"]), sources, "admin")
        assert got == c["expected"], c["name"]
        # the order of the fields is the order on the screen
        assert list(got["result"] or {}) == list(c["expected"]["result"] or {}), c["name"]


def _json(x):
    """Infinity and NaN are strings in the file"""
    if isinstance(x, dict):
        return {str(k): _json(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_json(v) for v in x]
    return number_text(x) if isinstance(x, float) and not math.isfinite(x) else x


def _twice(x):
    if not is_number(x):
        raise CalcError("twice: число — має бути числом")
    return x * 2


@pytest.mark.parametrize("case", _load("interpreter"), ids=lambda c: c["code"][-40:])
def test_language(case):
    options = RunOptions(
        inputs={"width": 100, "height": 50, "quantity": 10, "material": {"id": 1, "name": "Папір", "width": 320, "height": 450}, "post": [{"count": 1, "per": "item"}]},
        methods={"twice": (_twice, 1)},
        reserved=["coatingFront"],
        forbidden={"oldName": "Параметр «Старий» прибрано з виробу"},
        trace=True,
    )
    try:
        run = run_code(case["code"], options)
        got = {"result": _json(plain(run.result)), "lines": _json(run.lines), "fieldLines": _json(run.field_lines)}
    except CalcError as e:
        got = {"error": {"message": e.message, "line": e.line}}
    assert got == {k: v for k, v in case.items() if k != "code"}


def test_prices():
    golden = _load("pricing")
    for x in golden["material"]:
        assert item_prices(x["costUah"], [(t["mult"], t["round"]) for t in x["tiers"]]) == x["prices"]
    for x in golden["option"]:
        amort = amort_per_unit(x["amortCost"], x["amortUnits"], "EUR", x["fx"])
        assert amort == x["amort"]
        assert option_prices(x["cost"] * x["fx"]["EUR"], x["multipliers"], x["rounding"], amort) == x["prices"]
    for x in golden["units"]:
        assert sheet_units(x["len"], [(660, 2), (487, 1)]) == x["units"]


def test_rolls():
    for x in _load("pricing")["rolls"]:
        p = x["params"]
        params = RollParams(p["sideMarginMm"], p["layoutMarginMm"], p["loadMm"], p["rollWasteMm"], x["lengthM"])
        got = roll_layout(x["width"], params, x["w"], x["h"], x["qty"])
        assert vars(got) == {
            "fits": x["layout"]["fits"],
            "rows_a": x["layout"]["nA"],
            "rows_b": x["layout"]["nB"],
            "per_row_a": x["layout"]["perRowA"],
            "per_row_b": x["layout"]["perRowB"],
            "layout_length_mm": x["layout"]["layoutLengthMm"],
            "session_length_mm": x["layout"]["sessionLengthMm"],
            "area_m2": x["layout"]["areaM2"],
        }
