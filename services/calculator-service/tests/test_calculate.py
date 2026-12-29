"""POST /calculate"""
import json
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app

GOLDEN = Path(__file__).parent / "golden"


@pytest.fixture(scope="module")
def body():
    products = json.loads((GOLDEN / "products.json").read_text(encoding="utf-8"))
    return {
        "product": next(p for p in products if p["name"] == "Стікерпаки"),
        "sources": json.loads((GOLDEN / "sources.json").read_text(encoding="utf-8")),
        "audience": "admin",
    }


async def _post(body):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post("/calculate", json=body)


async def test_the_real_order_of_sticker_packs(body):
    """A6, 100 pcs: 13 sheets, 146 m, 833 ₴ — the sum of the real order"""
    r = await _post(body)
    assert r.status_code == 200
    data = r.json()
    assert (data["total"], data["perItem"], data["quantity"], data["issues"]) == (833, 8.33, 100, [])
    assert data["sheets"][0]["sheets"] == 13
    assert next(x for x in data["rows"] if x["field"] == "cut")["qty"] == 146


async def test_the_site_gets_no_parts_of_the_price(body):
    for audience in ({"audience": "site"}, {}):
        data = (await _post({k: v for k, v in body.items() if k != "audience"} | audience)).json()
        assert data["total"] == 833
        assert data["rows"] == [] and data["result"] is None


async def test_wrong_values_give_no_price(body):
    data = (await _post(body | {"values": {"quantity": 0}})).json()
    assert data["total"] is None and data["rows"] == []
    assert data["issues"][0]["field"] == "quantity"


async def test_broken_code_gives_no_price(body):
    product = body["product"] | {"calculation": {"code": "const result = { a: widh };", "extras": []}}
    data = (await _post(body | {"product": product})).json()
    assert data["total"] is None
    assert data["issues"] == [{"field": "layout", "message": "Невідома змінна widh. Можливо, width?"}]


async def test_incomplete_request_is_refused(body):
    assert (await _post({"product": body["product"]})).status_code == 422
    item = body["sources"]["items"][0] | {"prices": [1, 2, 3]}
    assert (await _post(body | {"sources": body["sources"] | {"items": [item]}})).status_code == 422
    assert (await _post(body | {"values": {"quantity": 1e300}})).status_code == 422
