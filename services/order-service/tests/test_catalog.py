"""«Обладнання», «Номенклатура», «Курси валют», «Довідники»."""
import json
from datetime import date, timedelta
from pathlib import Path

import pytest

from src import seeds
from src.services import nomenclature, office
from src.services.pricing import amort_per_unit, cost_uah, option_prices, tier_prices
from tests.conftest import branch, staff_of

ONES = [1] * 11
TIERS = [{"mult": 2, "round": 5}] + [{"mult": 1.5, "round": 1}] * 10


def option(**x) -> dict:
    return {"id": "", "name": "4+0", "required": False, "toggleable": True, "maxLengthMm": None, "cost": 0.05,
            "currency": "EUR", "multipliers": ONES, "rounding": ONES, **x}


def machine(**x) -> dict:
    return {"name": "Друкарська", "shortName": "Друк", "description": "", "branchId": "", "folderId": None, "imageId": None,
            "icon": "printer", "carrier": "sheet", "minW": 100, "minH": 100, "maxW": 330, "maxH": 487, "margins": {},
            "lengthUnits": [{"maxLengthMm": 660, "units": 2}, {"maxLengthMm": 487, "units": 1}], "unit": "клік",
            "amortCost": None, "amortCurrency": "EUR", "amortUnits": None,
            "options": [option(sides=1), option(name="4+4", sides=2)], "trainingMaterials": [], **x}


def group(folder: str, **x) -> dict:
    return {"name": "Папір", "folderId": folder, "description": "", "unit": "sheet", "tiers": TIERS,
            "priceFrom": date.today().isoformat(), "finishing": {}, "roll": None, "dryHours": 0, "options": [],
            "applyToItems": True, "keepIndividual": True, **x}


def item(group_id: str, **x) -> dict:
    return {"name": "Папір 200", "groupId": group_id, "carrier": "sheet", "cost": {"value": 10, "currency": "UAH"},
            "sizes": [{"id": "s0", "w": 320, "h": 450, "stock": 100}], **x}


@pytest.fixture
def call(api, boss):
    """Asks as the admin and checks the status."""

    async def ask(method: str, path: str, body=None, status: int = 200, headers=None):
        r = await api.request(method, path, json=body, headers=headers or boss)
        assert r.status_code == status, r.text
        return r.json() if r.content else None

    return ask


@pytest.fixture
async def paper(call) -> dict:
    """a folder with a group"""
    folder = await call("POST", "/nomenclature/nodes", {"kind": "folder", "name": "Матеріали", "parentId": None}, 201)
    node = await call("POST", "/nomenclature/nodes", {"kind": "group", "name": "Папір", "parentId": folder["id"]}, 201)
    return await call("PUT", f"/nomenclature/groups/{node['id']}", group(folder["id"]))


def test_prices_are_the_same_as_in_the_panel():
    """tests/data/prices.json is counted by the code of admin-v2"""
    data = json.loads((Path(__file__).parent / "data/prices.json").read_text())
    fx = data["fx"]
    for c in data["cases"]:
        cost, tiers, a = c["cost"], c["tiers"], c["amort"]
        assert tier_prices(cost_uah(cost["value"], cost["currency"], fx), tiers) == c["item"]
        o = {"cost": cost["value"], "currency": cost["currency"], "multipliers": [t["mult"] for t in tiers], "rounding": [t["round"] for t in tiers]}
        assert option_prices(o, amort_per_unit(a["cost"], a["units"], a["currency"], fx), fx) == c["option"]


async def test_equipment(api, boss, call):
    e = await call("POST", "/equipment/items", machine(), 201)
    assert [r["maxLengthMm"] for r in e["lengthUnits"]] == [487, 660]
    ids = [o["id"] for o in e["options"]]
    assert len(set(ids)) == 2 and e["status"] == "working" and e["options"][1]["sides"] == 2
    assert e["options"][0]["prices"] == [3.0] * 11  # 0.05 € × 43.5
    await call("POST", "/equipment/items", machine(name=" "), 422)
    await call("POST", "/equipment/items", machine(amortCost=5), 422)
    await call("POST", "/equipment/items", machine(maxH=1300), 422)
    await call("POST", "/equipment/items", machine(trainingMaterials=[{"type": "link", "title": "x", "url": "javascript:1"}]), 422)
    e = await call("PUT", f"/equipment/items/{e['id']}", {**e, "options": e["options"][::-1], "name": "Друкарська 2"})
    assert [o["id"] for o in e["options"]] == ids[::-1]

    f = await call("POST", "/equipment/folders", {"name": "Друк", "parentId": None}, 201)
    sub = await call("POST", "/equipment/folders", {"name": "Цифровий", "parentId": f["id"]}, 201)
    await call("PUT", f"/equipment/folders/{f['id']}", {"parentId": sub["id"]}, 422)
    await call("PUT", f"/equipment/items/{e['id']}/folder", {"folderId": sub["id"]})
    assert [x["count"] for x in await call("GET", "/equipment/folders")] == [1, 1]
    page = await call("GET", f"/equipment/items?folderId={f['id']}&q=друкарська")
    assert page["total"] == 1 and page["counts"] == {"all": 1, "working": 1, "repair": 0} and page["next_cursor"] is None
    await call("DELETE", f"/equipment/folders/{sub['id']}", status=204)
    assert (await call("GET", f"/equipment/items/{e['id']}"))["folderId"] is None

    # breakdown and repair
    url = f"/equipment/items/{e['id']}/events"
    await call("POST", url, {"type": "restored", "comment": "x"}, 409)
    await call("POST", url, {"type": "breakdown", "comment": " "}, 422)
    photo = (await api.post("/equipment/files", files={"file": ("a.png", b"png", "image/png")}, headers=boss)).json()
    r = await call("POST", url, {"type": "breakdown", "comment": "Не друкує", "photoIds": [photo["id"]]}, 201)
    assert r["status"] == "repair" and r["event"]["photos"][0]["url"] == photo["url"]
    await call("POST", url, {"type": "breakdown", "comment": "x"}, 409)
    await call("POST", url, {"type": "restored", "comment": "Ремінь", "repairCost": 10, "currency": "EUR"}, 201)
    events = await call("GET", url)
    assert [x["type"] for x in events] == ["restored", "breakdown"] and events[0]["repairCostUah"] == 435

    # another branch
    b = await call("PUT", "/branches/new", branch())
    copy = await call("POST", f"/equipment/items/{e['id']}/duplicate", {"branchId": b["id"]}, 201)
    assert copy["name"] == e["name"]
    assert sorted(x["name"] for x in await call("GET", "/equipment")) == ["Друкарська 2 · Друга", "Друкарська 2 · Основна філія"]
    assert {x["name"]: x["equipment"] for x in await call("GET", "/branches")} == {"Основна філія": 1, "Друга": 1}
    await call("PUT", f"/branches/{b['id']}", branch(workshop=False), 409)
    await call("PUT", f"/equipment/items/{copy['id']}", {**copy, "branchId": e["branchId"]})
    assert (await call("GET", f"/equipment/items/{copy['id']}/events"))[0]["comment"] == "Друга → Основна філія"
    await call("PUT", f"/branches/{b['id']}", branch(workshop=False))


async def test_files(api, boss):
    page = (await api.post("/equipment/files", files={"file": ("../x.html", b"<script>", "text/html")}, headers=boss)).json()
    r = await api.get(page["url"].removeprefix("/api/v1"))
    assert page["name"] == "x.html" and r.content == b"<script>"
    assert r.headers["content-type"] == "application/octet-stream" and r.headers["content-disposition"].startswith("attachment")
    assert (await api.post("/equipment/files", files={"file": ("a", b"1")})).status_code in (401, 403)
    _, his = await staff_of(api, boss, "prepress")
    big = {"file": ("a.jpg", b"0" * (10 * 1024 * 1024 + 1), "image/jpeg")}
    assert (await api.post("/equipment/files", files=big, headers=his)).status_code == 413


async def test_tree(call):
    def node(kind, name, parent=None, status=201):
        return call("POST", "/nomenclature/nodes", {"kind": kind, "name": name, "parentId": parent}, status)

    await node("group", "Без папки", status=422)
    a, b = await node("folder", "А"), await node("folder", "Б")
    g1, g2 = await node("group", "1", a["id"]), await node("group", "2", a["id"])
    await node("folder", "у групі", g1["id"], 422)
    await call("PATCH", f"/nomenclature/nodes/{g2['id']}", {"order": 0})
    names = [n["name"] for n in await call("GET", "/nomenclature/tree") if n["parentId"] == a["id"]]
    assert names == ["2", "1"]
    await call("PATCH", f"/nomenclature/nodes/{b['id']}", {"parentId": a["id"]})
    await call("PATCH", f"/nomenclature/nodes/{a['id']}", {"parentId": b["id"]}, 422)
    await call("PATCH", f"/nomenclature/nodes/{a['id']}", {"parentId": a["id"]}, 422)
    await call("PATCH", f"/nomenclature/nodes/{b['id']}", {"parentId": None})
    await call("PATCH", f"/nomenclature/nodes/{g1['id']}", {"parentId": None}, 422)


async def test_positions_and_stock(call, paper):
    i = await call("POST", "/nomenclature/items", item(paper["id"], thickness=0.18, attributes={"Колір": "Білий"}), 201)
    assert i["prices"][:2] == [20, 15] and i["thickness"] == 0.18 and len(i["priceHistory"]) == 1
    # the balance is not changed by the form
    sizes = [{"id": "s0", "w": 330, "h": 487, "stock": 5}, {"id": "s1", "w": 1, "h": 1, "stock": 5}]
    i = await call("PUT", f"/nomenclature/items/{i['id']}", {**i, "sizes": sizes})
    assert [s["stock"] for s in i["sizes"]] == [100, 0]
    copy = await call("POST", f"/nomenclature/items/{i['id']}/duplicate", status=201)
    assert copy["name"].endswith("(копія)") and copy["sizes"][0]["stock"] == 0
    await call("POST", "/nomenclature/items", item(paper["id"], supplierId="nobody"), 422)
    free = await call("POST", "/nomenclature/items", item(paper["id"], name="Папір клієнта", customerOwned=True), 201)
    assert free["cost"]["value"] == 0 and set(free["prices"]) == {0}
    roll = item(paper["id"], name="Рулон", carrier="roll", sizes=[], rollWidths=[{"id": "w", "width": 610, "lengthM": 30, "restMp": 12.5}])
    await call("POST", "/nomenclature/items", roll, 201)
    page = await call("GET", f"/nomenclature/items?groupId={paper['id']}&limit=3")
    assert page["total"] == 4 and page["next_cursor"] == "3" and page["counts"] == {"all": 4, "in_stock": 3, "none": 1, "under_order": 0}
    assert (await call("GET", "/nomenclature/items?carrier=roll"))["items"][0]["format"] == "610 мм"
    for query, n in {"q=клієнта": 1, "stock=zero": 1, "equipment=none": 4, "folderId=x": 0, f"folderId={paper['folderId']}": 4, "stockBelow=20": 2}.items():
        assert (await call("GET", f"/nomenclature/items?{query}"))["total"] == n, query


async def test_new_prices_wait_for_their_date(call, paper, monkeypatch):
    i = await call("POST", "/nomenclature/items", item(paper["id"]), 201)
    own = await call("POST", "/nomenclature/items", item(paper["id"], tiers=TIERS), 201)
    url, one = f"/nomenclature/groups/{paper['id']}", f"/nomenclature/items/{i['id']}"
    later = date.today() + timedelta(days=5)
    new = [{"mult": 3, "round": 1}] * 11
    g = await call("PUT", url, {**paper, "tiers": new, "priceFrom": later.isoformat(), "applyToItems": True, "keepIndividual": True})
    assert g["tiers"][0]["mult"] == 3 and g["priceFrom"] == later.isoformat()
    now = await call("GET", one)
    assert now["prices"][0] == 20 and [p["prices"][0] for p in now["priceHistory"]] == [30, 20]
    assert [x["scheduled"] for x in (await call("GET", "/nomenclature/items"))["items"]] == [True, False]
    # a new cost changes today's prices and the planned ones
    now = await call("PUT", one, {**now, "cost": {"value": 20, "currency": "UAH"}})
    assert [p["prices"][0] for p in now["priceHistory"]] == [60, 40]
    # the date has come
    monkeypatch.setattr(nomenclature, "today", lambda: later)
    monkeypatch.setattr("src.routes.nomenclature.today", lambda: later)
    assert (await call("GET", one))["prices"][0] == 60
    assert (await call("GET", f"/nomenclature/items/{own['id']}"))["prices"][0] == 20
    # an old date means today: the history is not rewritten
    g = await call("PUT", url, {**g, "tiers": TIERS, "priceFrom": "2020-01-01", "applyToItems": True, "keepIndividual": False})
    assert g["priceFrom"] == later.isoformat() and (await call("GET", one))["prices"][0] == 40
    assert (await call("GET", f"/nomenclature/items/{own['id']}"))["individual"] is False


async def test_finishing(call, paper):
    e = await call("POST", "/equipment/items", machine(), 201)
    a, b = (o["id"] for o in e["options"])
    folder = paper["folderId"]
    film = await call("POST", "/nomenclature/nodes", {"kind": "group", "name": "Плівка", "parentId": folder}, 201)
    gloss = await call("POST", "/nomenclature/items", item(film["id"], name="Глянець"), 201)
    i = await call("POST", "/nomenclature/items", item(paper["id"]), 201)
    wrong = {"print": [{"equipmentId": e["id"], "modes": [a, a, "gone", b]}, {"equipmentId": "gone", "modes": []}], "cut": [],
             "coatings": [{"groupId": film["id"], "variants": [gloss["id"], i["id"]]}]}
    g = await call("PUT", f"/nomenclature/groups/{paper['id']}", {**paper, "finishing": wrong, "applyToItems": True, "keepIndividual": True})
    assert g["finishing"] == {"print": [{"equipmentId": e["id"], "modes": [a, b]}], "cut": [], "coatings": [{"groupId": film["id"], "variants": [gloss["id"]]}]}
    row = (await call("GET", f"/nomenclature/items?equipment={e['id']}"))["items"][0]
    assert row["equipment"] == ["Друк"] and row["printDefaults"] == {e["id"]: a}

    keep = {"action": "keep"}
    bulk = {"itemIds": [i["id"]], "print": {**keep, "equipmentIds": []}, "cut": {**keep, "bindings": []}, "coatings": {"action": "remove", "groupIds": [film["id"]]},
            "modes": {"action": "add", "equipmentId": e["id"], "modes": [b], "defaultMode": b}, "dry": {"action": "replace", "hours": 4}}
    assert await call("POST", "/nomenclature/items/bulk-assign", bulk) == {"changed": 1}
    assert await call("POST", "/nomenclature/items/bulk-assign", bulk) == {"changed": 0}
    own = await call("GET", f"/nomenclature/items/{i['id']}")
    assert own["finishing"] == {"print": [{"equipmentId": e["id"], "modes": [b, a]}], "cut": [], "coatings": []} and own["dryHours"] == 4

    used = await call("GET", f"/equipment/usage?equipmentId={e['id']}&optionId={b}")
    assert [x["name"] for x in used["groups"]] == ["Папір"] and [x["id"] for x in used["items"]] == [i["id"]]
    await call("PUT", f"/equipment/items/{e['id']}", {**e, "options": e["options"][:1]})
    assert (await call("GET", f"/nomenclature/items/{i['id']}"))["finishing"]["print"][0]["modes"] == [a]
    assert (await call("GET", f"/nomenclature/groups/{paper['id']}"))["finishing"]["print"][0]["modes"] == [a]

    src = await call("GET", "/nomenclature/sources")  # what calculator-service takes
    assert src["machines"][0]["options"][0]["minUnits"] == 0 and "cost" not in json.dumps(src)
    assert src["groups"][0]["path"] == "Матеріали"


async def test_group_fields(call, paper):
    url = f"/nomenclature/groups/{paper['id']}"
    save = {**paper, "applyToItems": True, "keepIndividual": True}
    more = {"attributes": ["Колір"], "swatches": {"Колір": {"Синя": ["#1b2a78"]}, "Зайве": {}}, "sides": 2, "service": True}
    g = await call("PUT", url, {**save, **more})
    assert (g["attributes"], g["swatches"], g["sides"], g["service"]) == (["Колір"], {"Колір": {"Синя": ["#1b2a78"]}}, 2, True)
    # a form without these fields does not drop them
    assert (await call("PUT", url, {k: v for k, v in save.items() if k not in more}))["sides"] == 2
    await call("PUT", url, {**save, "attributes": ["Колір", "колір"]}, 422)
    await call("PUT", url, {**save, "options": [{"id": "o", "name": "Місце", "scheme": "point", "params": []}]}, 422)


async def test_rates(api, call, paper, monkeypatch):
    i = await call("POST", "/nomenclature/items", item(paper["id"], cost={"value": 1, "currency": "EUR"}), 201)
    await call("POST", "/equipment/items", machine(), 201)
    state = await call("GET", "/exchange-rates")
    assert state["nbu"] is None and state["history"] == []
    await call("PUT", "/exchange-rates", {"mode": "daily", "reservePct": 2, "rates": state["rates"]}, 422)
    new = {"EUR": 60, "USD": 50}
    assert await call("POST", "/exchange-rates/preview", new) == {"items": 1, "itemsTotal": 1, "options": 0, "optionsTotal": 2}
    state = await call("PUT", "/exchange-rates", {"mode": "manual", "reservePct": 2, "rates": new})
    assert state["rates"] == new and len(state["history"]) == 1
    assert (await call("GET", f"/nomenclature/items/{i['id']}"))["prices"][0] == 120
    assert await call("GET", "/settings/fx") == {"EUR": 60, "USD": 50, "UAH": 1}

    async def nbu():
        return office.datetime(2026, 12, 29), 50.001, 40

    monkeypatch.setattr(office, "fetch_nbu", nbu)
    async with seeds.AsyncSessionLocal() as db:
        await office.refresh_nbu(db)
    assert (await call("GET", "/settings/fx"))["EUR"] == 60  # by hand
    state = await call("PUT", "/exchange-rates", {"mode": "daily", "reservePct": 2, "rates": new})
    assert state["rates"] == {"EUR": 51.01, "USD": 40.8} and state["history"][0]["author"] == "За НБУ"
    assert (await call("GET", f"/nomenclature/items/{i['id']}"))["priceHistory"][0]["costUah"] == 51.01


async def test_first_rates_are_of_the_national_bank(call, monkeypatch):
    async def nbu():
        return office.datetime(2026, 12, 29), 50, 40

    monkeypatch.setattr(office, "fetch_nbu", nbu)
    async with seeds.AsyncSessionLocal() as db:
        await office.refresh_nbu(db)
    assert await call("GET", "/settings/fx") == {"EUR": 50, "USD": 40, "UAH": 1}


async def test_dictionaries(call, paper):
    d = await call("GET", "/dictionaries")
    assert d["suppliers"] == [] and d["cancelReasons"][-1]["name"] == "Інше"
    d["suppliers"] = [{"id": "a", "name": "Перший"}, {"id": "b", "name": "Другий"}]
    d = await call("PUT", "/dictionaries", d)
    await call("POST", "/nomenclature/items", item(paper["id"], supplierId="a"), 201)
    assert [s["used"] for s in (await call("GET", "/dictionaries"))["suppliers"]] == [1, 0]
    await call("PUT", "/dictionaries", {**d, "suppliers": d["suppliers"][1:]}, 409)
    await call("PUT", "/dictionaries", {**d, "refundReasons": []}, 422)
    await call("PUT", "/dictionaries", {**d, "suppliers": [*d["suppliers"], {"id": "c", "name": "перший"}]}, 422)
    d["suppliers"].reverse()
    await call("PUT", "/dictionaries", d)
    assert [s["name"] for s in await call("GET", "/suppliers")] == ["Другий", "Перший"]
    row = (await call("GET", "/nomenclature/items?supplier=a"))["items"][0]
    assert row["supplierName"] == "Перший"


async def test_costs_are_hidden(api, boss, call, paper):
    """The cost and the multipliers leave the server only for the admin, nobody else writes."""
    i = await call("POST", "/nomenclature/items", item(paper["id"], supplierId=None), 201)
    e = await call("POST", "/equipment/items", machine(amortCost=100, amortUnits=1_500_000), 201)
    _, manager = await staff_of(api, boss, "manager")
    _, worker = await staff_of(api, boss, "prepress")
    await call("GET", "/nomenclature/tree", status=403, headers=manager)
    await call("PUT", "/system/permissions", {"nomenclature:manager": True})
    one = await call("GET", f"/nomenclature/items/{i['id']}", headers=manager)
    assert one["cost"] is None and one["prices"][0] == 20 and one["priceHistory"][0]["costUah"] is None
    g = await call("GET", f"/nomenclature/groups/{paper['id']}", headers=manager)
    assert g["tiers"] is None and g["items"][0]["costUah"] is None
    rows = await call("GET", "/nomenclature/items", headers=manager)
    assert rows["items"][0]["cost"] is None
    await call("PUT", f"/nomenclature/items/{i['id']}", i, 403, manager)
    await call("GET", "/exchange-rates", status=403, headers=manager)
    his, workers = [await call("GET", f"/equipment/items/{e['id']}", headers=h) for h in (manager, worker)]
    assert his["amortCost"] is None and his["options"][0]["cost"] is None and his["options"][0]["prices"]
    assert workers["options"][0]["prices"] is None
    await call("PUT", f"/equipment/items/{e['id']}", e, 403, worker)
    await call("POST", f"/equipment/items/{e['id']}/events", {"type": "breakdown", "comment": "Шумить"}, 201, worker)
