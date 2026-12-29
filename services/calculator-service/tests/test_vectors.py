"""The 21 control cases of docs/admin-design/specs/16-cnst-vectors.json against the template codes.

As the `note` of the file says, they were made with simplified methods: one margin for all sides,
clicksPerSheet = print.sides, a roll without waste and flat prices. Those methods are given here, like in
admin-v2 lib/calculation/__tests__/vectors.test.ts; the real ones are checked in test_golden.py.
"""
import json
import math
import re
from pathlib import Path

import pytest

from app.calculation.interpreter import RunOptions
from app.calculation.methods import real_methods
from app.calculation.pricing import Priceable, PriceGroup, PriceGroups, PriceList
from app.calculation.run import calculate
from app.calculation.templates import TEMPLATE_CODE, TEMPLATE_KEYS

SPECS = Path(__file__).parents[3] / "docs/admin-design/specs"
CASES = json.loads((SPECS / "16-cnst-vectors.json").read_text(encoding="utf-8"))["cases"]
PART_FIELDS = ("material", "print", "coatingFront", "coatingBack")
PRICED = ("material", "print", "cut", "coatingFront", "coatingBack", "binding", "cup", "film", "press", "minCut", "frame", "fixing")


def _roll(width, w, h, amount):
    """one row along the roll: the better of the two orientations, no gap, no waste"""

    def length(across, along):
        per_row = math.floor(width / across)
        return math.ceil(amount / per_row) * along if per_row > 0 else math.inf

    return min(length(w, h), length(h, w)) / 1000


METHODS = {
    **real_methods(True),
    "clicksPerSheet": (lambda print_, _: print_["sides"], 2),
    "rollLength": (lambda m, w, h, amount: _roll(m["width"], w, h, amount), 4),
    "rollLengthMixed": (lambda m, places, amount: sum(_roll(m["width"], p["width"], p["height"], amount) for p in places), 3),
    "getPrice": (lambda item, _: item["unitPrice"], 2),
}


def _flat(o):
    return Priceable(o["name"], "", [o["unitPrice"]] * 11) if o and "unitPrice" in o else None


def _part(p):
    return {"coatingFront": None, "coatingBack": None, **p}


def _inputs(case):
    inputs = {"quantity": 0, **case["inputs"]}
    for k in ("cover", "block"):
        if inputs.get(k):
            inputs[k] = _part(inputs[k])
    if "inserts" in inputs:
        inputs["inserts"] = [_part(x) for x in inputs["inserts"]]
    if "stretch" in inputs:
        inputs = {"fixing": None, "frame": None, **inputs}
    return inputs


def _prices(inputs):
    out = {k: _flat(inputs.get(k)) for k in PRICED if k in inputs or k in ("frame", "fixing")}
    group = lambda p: PriceGroup({k: _flat(p.get(k)) for k in PART_FIELDS})  # noqa: E731
    for k in ("post", "custom", "shirts"):
        if k in inputs:
            out[k] = PriceList([_flat(x) for x in inputs[k]], shared_tier=k == "shirts")
    for k in ("cover", "block"):
        if k in inputs:
            out[k] = group(inputs[k]) if inputs[k] else None
    if "inserts" in inputs:
        out["inserts"] = PriceGroups([group(x) for x in inputs["inserts"]])
    return out


def _close(actual, expected, path):
    if isinstance(expected, dict):
        assert set(actual) == set(expected), path
        for k in expected:
            _close(actual[k], expected[k], f"{path}.{k}")
    elif isinstance(expected, list):
        assert len(actual) == len(expected), path
        for i, x in enumerate(expected):
            _close(actual[i], x, f"{path}[{i}]")
    else:
        assert actual == pytest.approx(expected, abs=0.001), path


def test_there_are_21_cases():
    assert len(CASES) == 21


@pytest.mark.parametrize("case", CASES, ids=[f"{i}-{c['template']}" for i, c in enumerate(CASES, 1)])
def test_control_case(case):
    inputs = _inputs(case)
    out = calculate(TEMPLATE_CODE[case["template"]], RunOptions(inputs=inputs, methods=METHODS), _prices(inputs), 1)
    assert out.error is None
    _close(out.result, case["expected"], "result")
    # rows are rounded to kopecks one by one
    assert out.total == pytest.approx(case["flatTotal"], abs=0.011)


def test_templates_are_the_ones_of_the_spec():
    spec = (SPECS / "16-cnst-formulas.md").read_text(encoding="utf-8")
    assert re.findall(r"```js\n(.*?)```", spec, re.S) == [TEMPLATE_CODE[k] for k in TEMPLATE_KEYS]
