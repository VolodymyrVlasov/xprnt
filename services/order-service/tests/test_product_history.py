"""«Хронологія змін» says the same as the code of admin-v2 (tests/data/product_changes.json)."""
import json
from pathlib import Path

from src.services.product_history import line_diff, product_changes

DATA = json.loads((Path(__file__).parent / "data/product_changes.json").read_text(encoding="utf-8"))


def test_changes():
    n = 0
    for p in DATA["products"]:
        for c in p["cases"]:
            got = product_changes(p["was"], c["now"], DATA["names"], lambda id: id or "")
            assert got == c["changes"], f"{p['was']['name']}: {c['name']}"
            n += 1
    assert n > 50


def test_no_changes():
    p = DATA["products"][0]["was"]
    assert product_changes(p, p, DATA["names"], str) == []


def test_lines():
    assert line_diff("a\nb\nc", "a\nx\nc\nd") == (["x", "d"], ["b"])
    assert line_diff("a\na", "a") == ([], ["a"])
