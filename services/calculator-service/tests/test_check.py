"""The check of a product, its preview and control examples are the same as in admin-v2 (tests/golden/check.json)."""
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.calculation.values import is_number
from app.main import app

GOLDEN = Path(__file__).parent / "golden"
CASES = json.loads((GOLDEN / "check.json").read_text(encoding="utf-8"))
SOURCES = {name: json.loads((GOLDEN / f"{file}.json").read_text(encoding="utf-8")) for name, file in (("good", "sources"), ("poor", "sources-poor"))}
client = TestClient(app)


def _ask(path, **body):
    r = client.post(f"/calculate{path}", json=body)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_check(case):
    for name, sources in SOURCES.items():
        assert _ask("/validate", product=case["product"], sources=sources) == case[name]
    got = _ask("/preview", product=case["product"], sources=SOURCES["good"])
    want = case["preview"]
    units = {k: v for k, v in want.pop("units").items() if k in got["units"]}
    assert {k: got["units"][k] for k in units} == units
    got.pop("units")
    assert got == want


def test_from_prices():
    products = {c["name"]: c["product"] for c in CASES if c["name"].endswith((": same", ": code"))}
    got = _ask("/from-prices", products=products, sources=SOURCES["good"])
    assert got["Листівки: same"] > 0 and got["Листівки: code"] is None
    assert all(is_number(got[k]) for k in got if k.endswith(": same"))
