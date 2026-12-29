"""«Конструктор виробів», «Вироби»: products in the database, prices from the real application of calculator-service."""
import copy
import sys
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi import HTTPException

from src import seeds
from src.models.constructor import ConstructorProducts
from src.services import calculator
from src.services.calculation import calculate_line
from tests.conftest import staff_of
from tests.test_catalog import call, item, machine, option, paper  # noqa: F401

sys.path.append(str(Path(__file__).parents[2] / "calculator-service"))
from app.main import app as calculator_app  # noqa: E402

PNG = {"file": ("a.png", b"png", "image/png")}


@pytest.fixture(autouse=True)
def service(monkeypatch):
    monkeypatch.setattr(calculator, "transport", httpx.ASGITransport(app=calculator_app))


@pytest.fixture
async def shop(call, paper) -> dict:  # noqa: F811
    """paper printed and cut on two machines, with a film for lamination"""
    press = await call("POST", "/equipment/items", machine(), 201)
    cutter = await call("POST", "/equipment/items", machine(name="Різак", shortName="Різак", unit="стос", options=[option(name="Гільйотина", cost=0.2)]), 201)
    film = await call("POST", "/nomenclature/nodes", {"kind": "group", "name": "Плівка", "parentId": paper["folderId"]}, 201)
    gloss = await call("POST", "/nomenclature/items", item(film["id"], name="Глянець", dryHours=3), 201)
    sheet = await call("POST", "/nomenclature/items", item(paper["id"]), 201)
    finishing = {
        "print": [{"equipmentId": press["id"], "modes": [o["id"] for o in press["options"]]}],
        "cut": [{"equipmentId": cutter["id"], "modes": [cutter["options"][0]["id"]]}],
        "coatings": [{"groupId": film["id"], "variants": [gloss["id"]]}],
    }
    await call("PUT", f"/nomenclature/groups/{paper['id']}", {**paper, "finishing": finishing, "applyToItems": True, "keepIndividual": True})
    return {"press": press, "cutter": cutter, "group": paper["id"], "sheet": sheet["id"], "gloss": gloss["id"]}


@pytest.fixture
async def draft(call, shop) -> dict:  # noqa: F811
    """what the constructor sends for a new product"""
    t = copy.deepcopy(next(t for t in await call("GET", "/product-templates") if t["key"] == "sheet"))
    material = next(p for p in t["params"] if p["type"] == "material")
    material.update(groups=[{"groupId": shop["group"], "excludedItemIds": []}], defaultItemId=shop["sheet"])
    category = (await call("GET", "/catalog/categories"))[0]["id"]
    parts = {k: t[k] for k in ("params", "calculation", "tech", "view")}
    return {"name": "Листівки", "categoryId": category, "templateKey": "sheet", "description": "", "status": "draft", "imageId": None, "icon": None, **parts}


@pytest.fixture
async def product(call, draft) -> dict:  # noqa: F811
    p = (await call("POST", "/products", draft, 201))["product"]
    return await call("PUT", f"/products/{p['id']}/status", {"status": "enabled"})


async def line(id_: str, values: dict):
    async with seeds.AsyncSessionLocal() as db:
        return await calculate_line(db, uuid.UUID(id_), values)


async def test_products_are_saved_with_their_history(api, boss, call, draft):  # noqa: F811
    await call("POST", "/products", {**draft, "name": " "}, 422)
    await call("POST", "/products", {**draft, "categoryId": "gone"}, 422)
    await call("POST", "/products", {**draft, "params": [*draft["params"], draft["params"][0]]}, 422)
    r = await call("POST", "/products", {**draft, "status": "enabled"}, 201)
    p, url = r["product"], f"/products/{r['product']['id']}"
    assert p["status"] == "draft" and r["validation"] is None and p["params"] == draft["params"] and p["tech"] == draft["tech"]
    await call("POST", "/products", {**draft, "name": "листівки"}, 409)

    photo = (await api.post("/products/files", files=PNG, headers=boss)).json()
    assert (await api.post("/products/files", files={"file": ("a.pdf", b"1", "application/pdf")}, headers=boss)).status_code == 422
    params = copy.deepcopy(p["params"])
    next(x for x in params if x["type"] == "quantity")["default"] = 200
    r = await call("PUT", url, {**p, "name": "Листівки А6", "status": "enabled", "imageId": photo["id"], "params": params})
    assert r["product"]["status"] == "enabled" and r["validation"]["errors"] == [] and r["product"]["imageUrl"] == photo["url"]
    assert {**await call("GET", url), "updatedAt": 0} == {**r["product"], "updatedAt": 0}
    events = await call("GET", f"{url}/history")
    assert [e["text"] for e in events] == ["Змінено виріб", "Створено за шаблоном «Листовий»"]
    labels = {c["label"]: (c["from"], c["to"]) for c in events[0]["changes"]}
    assert labels["Назва"] == ("Листівки", "Листівки А6") and labels["Стан"][1] == "Увімкнено" and len(labels) >= 4
    await call("PUT", url, r["product"])  # nothing has changed
    assert len(await call("GET", f"{url}/history")) == 2

    copies = [await call("POST", f"{url}/duplicate", status=201) for _ in range(2)]
    assert [c["name"] for c in copies] == ["Листівки А6 (копія)", "Листівки А6 (копія 2)"] and copies[0]["status"] == "draft"
    assert (await call("GET", f"/products/{copies[0]['id']}/history"))[0]["text"] == "Створено копією виробу «Листівки А6»"
    await call("PUT", f"/products/{copies[1]['id']}", {**copies[1], "name": copies[0]["name"]}, 409)

    page = await call("GET", "/products?limit=2&sort=name")
    assert page["total"] == 3 and page["next_cursor"] and page["items"][0]["name"] == "Листівки А6" and page["items"][0]["fromPrice"] is None
    assert (await call("GET", "/products?status=draft&q=копія 2"))["total"] == 1
    on = await call("GET", "/products?calculator=on")
    assert on["total"] == 1 and on["items"][0]["fromPrice"] > 0
    assert await call("GET", "/products/facets") == {"status": {"draft": 2, "enabled": 1, "disabled": 0}, "total": 3}
    await call("GET", f"/products/{uuid.uuid4()}", status=404)


async def test_a_product_with_errors_is_not_switched_on(call, draft):  # noqa: F811
    broken = {**draft, "calculation": {**draft["calculation"], "code": "const result = {"}}
    p = (await call("POST", "/products", broken, 201))["product"]
    url = f"/products/{p['id']}"
    r = await call("PUT", f"{url}/status", {"status": "enabled"}, 422)
    assert r["detail"].startswith("Виріб не можна ввімкнути") and r["errors"]
    assert (await call("POST", f"{url}/validate", {}))["errors"] == r["errors"]
    assert (await call("POST", "/products/new/validate", {"product": draft}))["errors"] == []
    r = await call("PUT", url, {**p, "status": "enabled", "name": "Інша"})
    assert r["product"]["status"] == "draft" and r["product"]["name"] == "Інша" and r["validation"]["errors"]
    assert (await call("GET", f"{url}/history"))[0]["text"] == "Змінено виріб, калькулятор вимкнено через помилки"


async def test_prices(call, draft, product, shop):  # noqa: F811
    url, values = f"/products/{product['id']}", {"quantity": 100, "coatingFrontId": shop["gloss"], "coatingBackId": shop["gloss"]}
    r = await call("POST", f"{url}/calculate", {"values": values})
    assert r["total"] > 0 and r["issues"] == [] and r["total"] == sum(x["cost"] for x in r["rows"] if x["priced"])
    assert r["work"]["dryHours"] == 3 and r["minutes"] == 0
    ops = [s["op"] for s in r["work"]["steps"]]
    assert any(o.startswith(f"eq:{shop['press']['id']}/") for o in ops) and any(o.startswith("nom:") for o in ops)
    # the same product, not saved yet
    assert await call("POST", "/products/new/calculate", {"values": values, "product": draft}) == r
    await call("POST", "/products/new/calculate", {"values": values}, 404)
    site = await call("POST", f"{url}/calculate", {"values": values, "audience": "site"})
    assert site["total"] == r["total"] and "work" not in site
    assert (await call("POST", "/products/new/calculation/preview", {"values": values, "product": draft}))
    # a dearer paper changes the price at once
    i = await call("GET", f"/nomenclature/items/{shop['sheet']}")
    await call("PUT", f"/nomenclature/items/{shop['sheet']}", {**i, "cost": {"value": 20, "currency": "UAH"}})
    assert (await call("POST", f"{url}/calculate", {"values": values}))["total"] > r["total"]


async def test_a_line_of_an_order(call, product, shop):  # noqa: F811
    values = {"quantity": 100, "sets": 2, "coatingFrontId": shop["gloss"]}
    x = await line(product["id"], values)
    assert x.qty == 200 and x.price == x.calc["total"] and x.product_name == "Листівки" and x.unit == "шт"
    assert {c.item_id for c in x.consumption} == {shop["sheet"], shop["gloss"]}
    assert [m.name for m in x.materials][0].startswith("Папір 200") and x.work.steps
    for id_, v, status in ((str(uuid.uuid4()), {}, 404), (product["id"], {"quantity": 1, "materialId": 999}, 422)):
        with pytest.raises(HTTPException) as e:
            await line(id_, v)
        assert e.value.status_code == status
    await call("PUT", f"/products/{product['id']}/status", {"status": "disabled"})
    with pytest.raises(HTTPException) as e:
        await line(product["id"], values)
    assert e.value.status_code == 409


async def test_who_may_what(api, boss, call, draft, product):  # noqa: F811
    _, manager = await staff_of(api, boss, "manager")
    _, worker = await staff_of(api, boss, "prepress")
    hidden = (await call("POST", "/products", {**draft, "name": "Чернетка"}, 201))["product"]
    url = f"/products/{product['id']}"
    assert (await call("GET", "/products", headers=manager))["total"] == 1
    assert (await call("GET", url, headers=manager))["name"] == "Листівки"
    assert (await call("POST", f"{url}/calculate", {"values": {}}, headers=manager))["total"] > 0
    await call("GET", f"/products/{hidden['id']}", status=404, headers=manager)
    await call("POST", f"/products/{hidden['id']}/calculate", {}, 404, manager)
    for method, path, body in (
        ("POST", "/products", draft), ("PUT", url, product), ("PUT", f"{url}/status", {"status": "draft"}), ("POST", f"{url}/duplicate", None),
        ("GET", f"{url}/history", None), ("GET", "/products/facets", None), ("GET", "/product-templates", None),
        ("POST", "/products/new/calculate", {"product": draft}), ("POST", f"{url}/validate", {}),
    ):
        await call(method, path, body, 403, manager)
    await call("PUT", "/system/permissions", {"products:prepress": True, "fin:prices:prepress": False})
    r = await call("POST", f"{url}/calculate", {"values": {}}, headers=worker)
    assert r["total"] == 0 and all(not x["price"] for x in r["rows"])
    src = await call("GET", "/products/sources", headers=worker)
    assert not any(any(i["prices"]) for i in src["items"]) and src["machines"][0]["options"][0]["prices"][0] == 0
    assert (await call("GET", "/products?calculator=on", headers=worker))["items"][0]["fromPrice"] is None
    for path in ("/products", url, "/products/sources", "/catalog/categories"):
        assert (await api.get(path)).status_code in (401, 403)


async def test_products_follow_the_equipment(call, draft, shop):  # noqa: F811
    params = copy.deepcopy(draft["params"])
    next(x for x in params if x["type"] == "print").update(disabledOptionKeys=["4+4"], defaultOptionKey="4+0", order=["4+4", "4+0"])
    p = (await call("POST", "/products", {**draft, "params": params}, 201))["product"]
    press = shop["press"]
    one, two = press["options"]
    used = f"/equipment/usage?equipmentId={press['id']}&optionId="
    assert "Листівки" in str((await call("GET", used + one["id"]))["products"]) and not (await call("GET", used + two["id"]))["products"]
    press = await call("PUT", f"/equipment/items/{press['id']}", {**press, "options": [{**one, "name": "Кольоровий"}, two]})
    now = next(x for x in (await call("GET", f"/products/{p['id']}"))["params"] if x["type"] == "print")
    assert now["defaultOptionKey"] == "Кольоровий" and now["order"] == ["4+4", "Кольоровий"] and now["disabledOptionKeys"] == ["4+4"]
    await call("PUT", f"/equipment/items/{press['id']}", {**press, "options": press["options"][:1]})
    now = next(x for x in (await call("GET", f"/products/{p['id']}"))["params"] if x["type"] == "print")
    assert now["order"] == ["Кольоровий"] and now["disabledOptionKeys"] == []
    assert (await call("GET", f"/products/{p['id']}/history"))[0]["author"] == "Система"


async def test_without_the_calculator(call, draft, product, monkeypatch):  # noqa: F811
    def away(request):
        raise httpx.ConnectError("no")

    monkeypatch.setattr(calculator, "transport", httpx.MockTransport(away))
    url = f"/products/{product['id']}"
    await call("POST", f"{url}/calculate", {"values": {}}, 503)
    assert (await call("GET", "/products?calculator=on"))["items"][0]["fromPrice"] is None
    assert (await call("POST", "/products", {**draft, "name": "Нова"}, 201))["product"]["status"] == "draft"
    await call("PUT", url, {**product, "name": "Інша"}, 503)
    assert (await call("GET", url))["name"] == "Листівки"  # nothing is half-saved


async def test_an_order_is_sold_at_the_price_of_the_calculator(api, boss, call, product):  # noqa: F811
    own = {
        "form": "fop", "name": "Тестовий Тест", "code": "", "vatCode": "", "address": "", "director": "", "tax": "single2",
        "vat": False, "retail": True, "otherIncome": {"year": 2026, "amount": 0}, "isDefault": True, "accounts": [],
    }
    await call("PUT", "/own-companies/new", own)
    client = (await call("POST", "/clients", {"contact": {"name": "Клієнт", "points": [{"kind": "phone", "value": "0671112233"}]}}, 201))["contactId"]
    values = {"quantity": 100}
    x = await line(product["id"], values)
    item_ = {"name": "Листівки", "qty": 1, "price": 1, "productId": product["id"], "config": {"values": values}}
    form = {"contact_id": client, "payment_method": "cash", "channel": "offline", "delivery": {"type": "pickup"}, "items": [item_]}
    o = await call("POST", "/orders", form, 201)
    assert float(o["total_price"]) == x.price > 1
    sold = (await call("GET", f"/orders/{o['number']}"))["items"][0]
    assert (sold["qty"], sold["work"]["steps"][0]["op"]) == (x.qty, x.work.steps[0].op)
