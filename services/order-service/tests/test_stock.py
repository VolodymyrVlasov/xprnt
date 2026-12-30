"""«Склад»: the balances change only by documents, an order takes its material at «Готово»."""
import json
from datetime import date

import pytest

from src.services import invoice_reader
from src.services.invoice_reader import Reading
from src.services.stock import split_rolls
from src.services.stock_model import from_scan, pack_of, parse_fact, positions, price_from_sum, qty_unit, valid_qty
from tests.conftest import branch, staff_of
from tests.test_catalog import group, item
from tests.test_orders import Shop, calculator, line, shop  # noqa: F401 — fixtures

DAY = date.today().isoformat()


def test_rules_are_the_same_as_in_the_panel():
    """the cases of features/stock/__tests__/model.test.ts and scan.test.ts"""
    assert [parse_fact(x) for x in ("3*250+120", "3 х 250 + 120", "12,5", "0", "", "3*", "-5", "1e5")] == [870, 870, 12.5, 0, None, None, None, None]
    assert valid_qty(1.25, "mp") and not valid_qty(1.255, "mp") and not valid_qty(1.5, "sheet")
    assert qty_unit(4250, "sheet") == "4\u00a0250 арк" and qty_unit(-48.82, "mp") == "−48,82 м.п."
    assert [positions(n) for n in (1, 3, 11, 25)] == ["1 позиція", "3 позиції", "11 позицій", "25 позицій"]
    assert price_from_sum(945.5, 1, 30, 610) == 51.6667 and price_from_sum(100, 0, 30, None) is None
    assert pack_of("Папір, пач. 250 арк", "sheet") == 250 and pack_of("мат. 0,610×30 м", "mp") == 30 and pack_of("180 г/м2", "mp") is None
    row = {"text": "Папір пач. 250 арк", "unit": "пач", "qty": 8, "price": 1281.25, "sum": 10250}
    assert from_scan(row, "sheet", None, False, None, 1.2) == ({"packs": 8, "perPack": 250, "price": 6.15}, True)
    row = {"text": "Плівка", "unit": "м²", "qty": 18.3, "price": 100, "sum": None}
    assert from_scan(row, "mp", 610, True, 30, 1) == ({"packs": 1, "perPack": 30, "price": 100}, True)
    row = {"text": "Папір", "unit": "кг", "qty": 5, "price": None, "sum": None}
    assert from_scan(row, "sheet", None, False, None, 1) == ({"packs": 1, "perPack": 5, "price": None}, False)
    assert split_rolls(75, 30) == [30, 30, 15] and split_rolls(60, 30) == [30, 30] and split_rolls(0, 30) == [] and split_rolls(5, 0) == [5]


@pytest.fixture
async def store(shop) -> Shop:  # noqa: F811
    """Paper 1 (100 sheets), film 2 by m² (rolls 30 and 12.5 m), a supplier, the branch of the installation."""
    folder = await shop("POST", "/nomenclature/nodes", {"kind": "folder", "name": "Матеріали", "parentId": None}, 201)
    ids = []
    for name, unit in (("Папір", "sheet"), ("Плівка", "m2")):
        node = await shop("POST", "/nomenclature/nodes", {"kind": "group", "name": name, "parentId": folder["id"]}, 201)
        await shop("PUT", f"/nomenclature/groups/{node['id']}", group(folder["id"], name=name, unit=unit))
        ids.append(node["id"])
    shop.groups = ids
    await shop("POST", "/nomenclature/items", item(ids[0]), 201)
    widths = [{"id": "w610", "width": 610, "lengthM": 30, "restMp": 42.5}]
    await shop("POST", "/nomenclature/items", item(ids[1], name="Плівка мат", carrier="roll", sizes=[], rollWidths=widths, cost={"value": 100, "currency": "UAH"}), 201)
    d = await shop("GET", "/dictionaries")
    await shop("PUT", "/dictionaries", {**d, "suppliers": [{"id": "s1", "name": "Папірус"}]}, )
    shop.home = (await shop("GET", "/branches/mine"))["home"]
    return shop


async def balance(ask: Shop, key: str, query: str = "") -> dict:
    return next(b for b in (await ask("GET", f"/stock/balances{query}"))["items"] if b["id"] == key)


def receipt(*lines, **x) -> dict:
    rows = [{"id": str(n), "itemId": i, "sizeId": s, "packs": p, "perPack": per, "price": price} for n, (i, s, p, per, price) in enumerate(lines)]
    return {"branchId": None, "supplierId": "s1", "invoiceNo": "77", "date": DAY, "updateCost": True, "comment": "", "lines": rows, "post": True, **x}


async def test_opening_balances(store):
    paper, film = await balance(store, "1:s0"), await balance(store, "2:w610")
    assert (paper["onHand"], paper["size"], paper["unit"], paper["value"], paper["lastAt"]) == (100, "SRA3", "sheet", 1000, None)
    assert film["onHand"] == 42.5 and film["value"] == 2592.5 and film["areaWidth"] == 610 and film["perPack"] == 30
    assert [(r["no"], r["restMp"]) for r in film["rolls"]] == [("R-0001", 30), ("R-0002", 12.5)]
    rolls = await store("GET", "/nomenclature/items/2/rolls")
    assert [(r["no"], r["status"], r["width"]) for r in rolls] == [("R-0002", "open", 610), ("R-0001", "new", 610)]
    page = await store("GET", "/stock/balances?limit=1&sort=onHand&dir=asc")
    assert (page["total"], page["items"][0]["id"], page["next_cursor"], page["value"]) == (2, "2:w610", "1", 3592.5)
    for query, n in {"q=мат": 1, "carriers=roll": 1, "suppliers=none": 2, "groups=none-chosen": 0, "reserved=true": 0, "inStock=true": 2}.items():
        assert (await store("GET", f"/stock/balances?{query}"))["total"] == n, query
    assert [(g["name"], g["count"], g["countRows"]) for g in await store("GET", "/stock/groups")] == [("Папір", 1, 1), ("Плівка", 1, 2)]
    # the card shows the sum of the shelves, a size with something on them stays
    i = await store("GET", "/nomenclature/items/1")
    assert i["sizes"][0]["stock"] == 100
    assert await store.no("PUT", "/nomenclature/items/1", {**i, "sizes": [{"id": "new", "w": 1, "h": 1}]}) == (409, "Розмір має залишок на складі: спершу спишіть його")
    assert (await store("PUT", "/nomenclature/items/1", {**i, "sizes": [{**i["sizes"][0], "stock": 7}]}))["sizes"][0]["stock"] == 100


async def test_receipt(store):
    draft = await store("POST", "/stock/receipts", receipt((1, "s0", 2, 250, None), post=False))
    assert draft["number"] == "ПН-1" and (await balance(store, "1:s0"))["onHand"] == 100
    url = f"/stock/receipts/{draft['id']}"
    no = lambda *lines, **x: store.no("PUT", url, receipt(*lines, **x))  # noqa: E731
    assert await no((1, "s0", 2, 250, None)) == (422, "Папір 200: вкажіть ціну")
    assert await no((1, "s0", 2, 250.5, 12), (1, "s0", 1, 0.5, 12)) == (422, "Папір 200: перевірте кількість")
    assert await no((2, "w610", 1.5, 30, 12)) == (422, "Плівка мат: перевірте кількість")
    assert await no((1, "s0", 1, 1, 1), supplierId=None) == (422, "Виберіть постачальника")
    assert await no() == (422, "Додайте позиції")
    assert await no((9, "s0", 1, 1, 1)) == (422, "Позицію не знайдено")
    await store("PUT", url, receipt((1, "s0", 2, 250, 12), (2, "w610", 2, 30, 120)))
    assert (await balance(store, "1:s0"))["onHand"] == 600 and (await balance(store, "1:s0"))["perPack"] == 250
    film = await balance(store, "2:w610")
    assert film["onHand"] == 102.5 and [r["no"] for r in film["rolls"]][2:] == ["R-0003", "R-0004"]
    paper = await store("GET", "/nomenclature/items/1")
    assert paper["cost"]["value"] == 12 and paper["prices"][0] == 25
    view = await store("GET", url)
    assert (view["state"], view["amount"], view["summary"], view["duplicate"]) == ("posted", 10392, "Папірус · накладна 77", None)
    assert (await store("GET", "/stock/receipts/duplicate?supplierId=s1&invoiceNo=77"))["number"] == "ПН-1"
    assert await store.no("PUT", url, receipt()) == (409, "Проведений документ не змінюється")
    assert await store.no("DELETE", f"/stock/documents/{draft['id']}") == (409, "Видалити можна лише чернетку")
    d = await store("GET", "/dictionaries")
    assert (await store.no("PUT", "/dictionaries", {**d, "suppliers": []}))[1] == "«Папірус» стоїть у надходженнях складу"

    # something of it is used: it cannot be taken back
    spent = await store("POST", "/stock/writeoffs", {"branchId": None, "balanceId": "1:s0", "roll": None, "qty": 400, "reason": "Брак", "comment": ""})
    cancel = f"/stock/documents/{draft['id']}/cancel"
    assert await store.no("POST", cancel) == (409, "Матеріал уже використано: Папір 200, СП-1")
    await store("POST", f"/stock/documents/{spent['id']}/cancel")
    await store("POST", cancel)
    assert (await balance(store, "1:s0"))["onHand"] == 100 and (await balance(store, "2:w610"))["onHand"] == 42.5
    paper = await store("GET", "/nomenclature/items/1")
    assert paper["cost"]["value"] == 10 and len(await store("GET", "/nomenclature/items/2/rolls")) == 2
    moves = await store("GET", "/nomenclature/items/1/movements")
    assert [(m["doc"], m["delta"], m["rest"]) for m in moves] == [
        ("Скасовано: Надходження ПН-1", -500, 100), ("Скасовано: Списання СП-1", 400, 600), ("Списання СП-1", -400, 200), ("Надходження ПН-1", 500, 600),
    ]
    assert await store.no("POST", cancel) == (409, "Цей документ не скасовується")


async def test_write_off_and_a_roll(store):
    no = lambda **x: store.no("POST", "/stock/writeoffs", {"branchId": None, "balanceId": "1:s0", "roll": None, "qty": 1, "reason": "Брак", "comment": "", **x})  # noqa: E731
    assert await no(balanceId="x") == (422, "Виберіть позицію")
    assert await no(qty=1.5) == (422, "Вкажіть кількість")
    assert await no(reason="") == (422, "Виберіть причину")
    assert await no(reason="Інше") == (422, "Напишіть коментар")
    assert await no(qty=101) == (422, "На складі стільки немає")
    assert await no(balanceId="2:w610") == (422, "Виберіть рулон")
    d = await store("POST", "/stock/writeoffs", {"branchId": None, "balanceId": "2:w610", "roll": "R-0001", "qty": 5.25, "reason": "Пошкоджено", "comment": ""})
    view = await store("GET", f"/stock/documents/{d['id']}")
    assert (view["summary"], view["amount"], view["lines"][0]["roll"]) == ("Плівка мат · 610 мм · 5,25 м.п. · Пошкоджено", -320.25, "R-0001")
    rolls = {r["no"]: r for r in await store("GET", "/nomenclature/items/2/rolls")}
    assert (rolls["R-0001"]["status"], rolls["R-0001"]["restMp"]) == ("open", 24.75)
    closed = await store("POST", f"/nomenclature/rolls/{rolls['R-0001']['id']}/close", {"actualCoreMm": 40})
    assert (closed["status"], closed["restMp"]) == ("closed", 0) and (await balance(store, "2:w610"))["onHand"] == 12.5
    assert (await store.no("POST", f"/nomenclature/rolls/{rolls['R-0001']['id']}/close", {"actualCoreMm": 40}))[0] == 409
    docs = await store("GET", "/stock/documents?types=close,writeoff")
    assert [(x["type"], x["number"], x["itemId"]) for x in docs["items"]] == [("close", "R-0001", 2), ("writeoff", "СП-1", None)]
    assert (await store("GET", f"/stock/documents?q=СП-1&from={DAY}&states=posted"))["total"] == 1
    assert (await store("GET", "/stock/documents?types=none-chosen"))["total"] == 0


async def work(store, to: str = "execution", **x) -> str:
    """a paid order in this state"""
    o = await store.order(items=[line(**x)])
    await store("POST", f"/orders/{o['number']}/payments", {"method": "bank", "amount": 1200}, 201)
    if to != "execution":
        await store("PUT", f"/orders/{o['number']}/status", {"status": to})
    return o["number"]


@pytest.fixture
def takes(monkeypatch, calculator):  # noqa: F811
    """What the calculator says an item needs."""
    from src.services import orders

    answer = orders.calculate_line

    def of(*consumption):
        async def more(db, product_id, values):
            return (await answer(db, product_id, values)).model_copy(update={"consumption": list(consumption)})

        monkeypatch.setattr(orders, "calculate_line", more)

    return of


async def test_an_order_takes_its_material(store):
    status = lambda n, s, **x: store("PUT", f"/orders/{n}/status", {"status": s, **x})  # noqa: E731
    back = {"reason": "Брак", "comment": "ще раз"}
    n = await work(store)
    b = await balance(store, "1:s0")
    assert (b["onHand"], b["reserved"], b["available"]) == (100, 10, 90)
    assert next(i for i in (await store("GET", "/nomenclature/sources"))["items"] if i["id"] == 1)["reserve"] == 10
    await status(n, "done")
    b = await balance(store, "1:s0")
    assert (b["onHand"], b["reserved"]) == (90, 0)
    d = (await store("GET", "/stock/documents?types=order"))["items"]
    assert [(x["number"], x["orderNo"], x["author"], x["amount"], x["summary"]) for x in d] == [(n, n, "Система", -100, "Папір 200 · SRA3 · 10 арк")]
    await status(n, "printed", **back)
    assert (await balance(store, "1:s0"))["onHand"] == 100
    await status(n, "done")
    await status(n, "successful")
    assert (await balance(store, "1:s0"))["onHand"] == 90
    assert [x["state"] for x in (await store("GET", "/stock/documents?types=order"))["items"]] == ["posted", "canceled"]
    # a reprint of a tenth takes a tenth
    items = (await store("GET", f"/orders/{n}"))["items"]
    r = await store("POST", f"/orders/{n}/reprint", {"items": [{"id": items[0]["id"], "qty": 100}], "reason": "Брак", "responsible": "Тест"}, 201)
    assert (await balance(store, "1:s0"))["reserved"] == 1, r


async def test_metres_come_from_the_open_roll(store, takes):
    takes({"itemId": 2, "qty": 12.2})  # m² → 20 m
    n = await work(store, "done")
    rests = {r["no"]: (r["restMp"], r["status"]) for r in await store("GET", "/nomenclature/items/2/rolls")}
    assert rests == {"R-0002": (0, "open"), "R-0001": (22.5, "open")}
    # the roll is closed, then the order goes back and is ready again: the other roll does not pay for it
    roll = next(r for r in await store("GET", "/nomenclature/items/2/rolls") if r["no"] == "R-0002")
    await store("POST", f"/nomenclature/rolls/{roll['id']}/close", {"actualCoreMm": 0})
    await store("PUT", f"/orders/{n}/status", {"status": "printed", "reason": "Брак", "comment": "ще раз"})
    await store("PUT", f"/orders/{n}/status", {"status": "done"})
    assert (await balance(store, "2:w610"))["onHand"] == 22.5
    # an order is never stopped: the balance goes below zero
    takes({"itemId": 2, "qty": 61})
    await work(store, "done")
    assert (await balance(store, "2:w610"))["onHand"] == -77.5
    card = await store("GET", "/nomenclature/items/2")
    assert (await store("PUT", "/nomenclature/items/2", card))["rollWidths"][0]["restMp"] == -77.5


async def test_cancel_on_the_press(store):
    first, second, third = await work(store), await work(store, "printing"), await work(store, "printing")
    ids = {n: (await store("GET", f"/orders/{n}"))["id"] for n in (first, second, third)}
    assert await store("GET", f"/stock/orders/{first}/materials") == []
    asked = await store("GET", f"/stock/orders/{second}/materials")
    assert asked == [{"balanceId": "1:s0", "name": "Папір 200", "size": "SRA3", "unit": "sheet", "qty": 10}]
    # not from the journal: nobody would ask
    allowed = {t["status"]: t["allowed"] for t in await store("GET", f"/orders/transitions?ids={','.join(ids.values())}")}
    assert allowed["canceled"] == [ids[first]]
    r = await store("POST", "/orders/bulk-status", {"ids": list(ids.values()), "status": "canceled"})
    assert (r["changed"], r["skipped"]) == ([first], [second, third])
    url, body = f"/orders/{second}/status", {"status": "canceled", "reason": "Брак"}
    assert await store.no("PUT", url, body) == (422, "Вкажіть, скільки матеріалу списати")
    assert await store.no("PUT", url, {**body, "writeOff": [{"balanceId": "1:s0", "qty": 11}]}) == (422, "Перевірте кількість матеріалу")
    await store("PUT", url, {**body, "writeOff": [{"balanceId": "1:s0", "qty": 4}]})
    await store("PUT", f"/orders/{third}/status", {**body, "writeOff": [{"balanceId": "1:s0", "qty": 0}]})
    b = await balance(store, "1:s0")
    assert (b["onHand"], b["reserved"]) == (96, 0) and (await store("GET", "/stock/documents"))["total"] == 1


async def test_count(store):
    await work(store, "printed")  # 10 sheets are printed, not written off yet
    body = {"branchId": None, "scope": "all", "groupIds": [], "balanceIds": [], "showBook": False}
    c = await store("POST", "/stock/counts", body)
    assert (await store("GET", "/stock/counts/open")) == {"count": 1}
    assert await store.no("POST", "/stock/counts", {**body, "scope": "groups", "groupIds": [store.groups[0]]}) == (409, "Частину позицій уже рахують у ПО-1")
    url = f"/stock/counts/{c['id']}"
    assert await store.no("POST", f"{url}/post") == (422, "Ще нічого не пораховано")
    row = (await store("GET", url))["rows"][0]
    assert (row["book"], row["inWork"], row["expected"], row["fact"]) == (100, 10, 90, None)
    assert (await store.no("PUT", f"{url}/lines/c1", {"text": "багато"}))[0] == 422
    row = (await store("PUT", f"{url}/lines/c1", {"text": "2*40+5", "reason": "Брак не списано"}))["rows"][0]
    assert (row["fact"], row["diff"], row["amount"], row["reason"]) == (85, -5, -50, "Брак не списано")
    # a movement after the fact does not spoil it
    await store("POST", "/stock/writeoffs", {"branchId": None, "balanceId": "1:s0", "roll": None, "qty": 20, "reason": "Брак", "comment": ""})
    await store("PUT", f"{url}/lines/c2", {"text": "30"})
    await store("PUT", f"{url}/lines/c3", {"text": "13,1"})
    await store("POST", f"{url}/post")
    assert (await balance(store, "1:s0"))["onHand"] == 75 and (await balance(store, "2:w610"))["onHand"] == 43.1
    doc = await store("GET", f"/stock/documents/{c['id']}")
    assert (doc["summary"], doc["amount"], len(doc["lines"])) == ("Весь склад · 3 позиції", -13.4, 2)
    assert await store.no("PUT", f"{url}/lines/c1", {"text": "1"}) == (409, "Переоблік уже закінчено")
    await store("POST", f"/stock/documents/{c['id']}/cancel")
    assert (await balance(store, "1:s0"))["onHand"] == 80
    other = await store("POST", "/stock/counts", {**body, "scope": "items", "balanceIds": ["1:s0"]})
    await store("POST", f"/stock/counts/{other['id']}/cancel")
    assert await store("GET", "/stock/counts/open") == {"count": 0}


async def test_transfer(store):
    second = (await store("PUT", "/branches/new", branch()))["id"]
    lines = [{"id": "a", "itemId": 1, "sizeId": "s0", "roll": None, "qty": 40}, {"id": "b", "itemId": 2, "sizeId": "w610", "roll": "R-0001", "qty": 0}]
    body = {"fromBranchId": store.home, "toBranchId": second, "comment": "", "lines": lines, "send": True}
    assert await store.no("POST", "/stock/transfers", {**body, "toBranchId": store.home}) == (422, "Виберіть дві різні філії")
    assert await store.no("POST", "/stock/transfers", {**body, "lines": [{**lines[0], "qty": 101}]}) == (422, "Папір 200: на складі стільки немає")
    t = await store("POST", "/stock/transfers", {**body, "send": False})
    url = f"/stock/transfers/{t['id']}"
    await store("PUT", url, body)
    b = await balance(store, "1:s0")
    assert (b["onHand"], b["inTransit"], b["byBranch"]) == (60, 40, {store.home: 60, second: 0})
    film = await balance(store, "2:w610")
    assert (film["onHand"], film["inTransit"]) == (12.5, 30)
    view = await store("GET", url)
    assert (view["state"], view["canAccept"], view["sent"]["by"] != "", view["amount"]) == ("transit", True, True, None)
    assert await store.no("POST", f"{url}/accept", {"received": {"a": 41, "b": 30}}) == (422, "Папір 200: приїхало більше, ніж відправлено")
    assert await store.no("POST", f"{url}/accept", {"received": {"a": 40}}) == (422, "Плівка мат: вкажіть, скільки приїхало")
    await store("POST", f"{url}/accept", {"received": {"a": 38, "b": 30}})
    b = await balance(store, "1:s0")
    assert (b["onHand"], b["inTransit"], b["byBranch"]) == (98, 0, {store.home: 60, second: 38})
    assert (await balance(store, "2:w610"))["byBranch"] == {store.home: 12.5, second: 30}
    assert (await store("GET", url))["lossNo"] == "СП-1"
    # the order takes from the branch that makes it
    o = await store.order(production_branch_id=second)
    await store("PUT", f"/orders/{o['number']}/status", {"status": "paid"})
    await store("PUT", f"/orders/{o['number']}/status", {"status": "done"})
    assert (await balance(store, "1:s0"))["byBranch"] == {store.home: 60, second: 28}
    # and back, canceled on the way
    again = await store("POST", "/stock/transfers", {**body, "fromBranchId": second, "toBranchId": store.home, "lines": [{**lines[0], "qty": 28}, lines[1]]})
    await store("POST", f"/stock/transfers/{again['id']}/cancel")
    assert (await balance(store, "1:s0"))["byBranch"] == {store.home: 60, second: 28}
    assert (await balance(store, "2:w610"))["byBranch"] == {store.home: 12.5, second: 30}
    rests = [m["rest"] for m in await store("GET", "/nomenclature/items/1/movements")]
    assert rests == [28, 0, 28, 38, 40, 60]


async def test_rights(api, boss, store):
    second = (await store("PUT", "/branches/new", branch()))["id"]
    _, headers = await staff_of(api, boss, "postpress")
    worker = Shop(api, headers)
    page = await worker("GET", "/stock/balances")
    assert page["value"] is None and page["items"][0]["value"] is None and page["items"][0]["costUah"] is None
    draft = await worker("POST", "/stock/receipts", receipt((1, "s0", 1, 250, 999), post=False))
    assert (await store("GET", f"/stock/receipts/{draft['id']}"))["lines"][0]["price"] is None
    assert await worker.no("POST", "/stock/receipts", receipt((1, "s0", 1, 250, 9))) == (403, "Провести надходження може адміністратор")
    await store("PUT", f"/stock/receipts/{draft['id']}", receipt((1, "s0", 1, 250, 9), branchId=store.home))
    assert (await worker("GET", f"/stock/receipts/{draft['id']}"))["amount"] is None
    assert (await worker.no("POST", f"/stock/documents/{draft['id']}/cancel"))[0] == 403
    c = await worker("POST", "/stock/counts", {"branchId": None, "scope": "all", "groupIds": [], "balanceIds": [], "showBook": False})
    row = (await worker("PUT", f"/stock/counts/{c['id']}/lines/c1", {"text": "5"}))["rows"][0]
    assert (row["fact"], row["book"], row["diff"], row["amount"]) == (5, None, None, None)
    assert (await worker.no("POST", f"/stock/counts/{c['id']}/post"))[0] == 403
    # another branch does not exist for them
    other = await store("POST", "/stock/receipts", receipt((1, "s0", 1, 250, 9), branchId=second, invoiceNo="78"))
    assert (await worker.no("GET", f"/stock/documents/{other['id']}"))[0] == 404
    assert await worker.no("POST", "/stock/receipts", receipt(branchId=second, post=False)) == (422, "Виберіть філію")
    assert (await api.get("/stock/balances")).status_code in (401, 403)


READ = {
    "kind": "invoice", "number": "512", "supplierName": "папірус", "withVat": False, "vatRate": 20, "net": 5000, "vat": 1000, "total": 6000,
    "lines": [
        {"text": "Папір 200 г SRA3, пач. 250 арк", "unit": "пач", "qty": 4, "price": 1250, "sum": 5000, "item": "1:s0", "sure": True},
        {"text": "Стакан білий", "unit": "шт", "qty": 36, "price": 45, "sum": None, "item": "9:x", "sure": True},
    ],
}


@pytest.fixture
async def ai(store, monkeypatch):
    """The module is on, the model is replaced: `ai.answer` is what it reads, `ai.asked` — what it was given."""
    class Ai:
        answer, asked = READ, []

    async def read(*args):
        Ai.asked = args
        return Reading(**Ai.answer) if Ai.answer else None

    from src.services import modules
    monkeypatch.setattr(invoice_reader, "read", read)
    active = modules.active
    state = {"on": False}

    async def on(db):
        return [*await active(db), *(["ai.invoices"] if state["on"] else [])]

    async def secret(*_):
        return "key"

    monkeypatch.setattr(modules, "active", on)
    monkeypatch.setattr(modules, "secret_of", secret)
    Ai.state = state
    return Ai


async def test_scan_fills_a_draft(api, store, ai):
    async def send(**x):
        return await api.post("/stock/receipts/scan", files={"files": ("n.pdf", b"%PDF", "application/pdf")}, data=x, headers=store.headers)

    assert (await send()).json()["detail"] == "Розпізнавання документів вимкнено"
    ai.state["on"] = True
    d = (await send()).json()
    _, model, pages, names, known = ai.asked
    assert (model, pages[0].data, names, known[0]) == ("haiku", b"%PDF", ["Папірус"], ("1:s0", "Папір 200 · SRA3"))
    view = await store("GET", f"/stock/receipts/{d['id']}")
    line_, scan = view["lines"][0], view["scan"]
    assert (view["state"], view["supplierId"], view["invoiceNo"], len(view["lines"])) == ("draft", "s1", "512", 1)
    assert (line_["packs"], line_["perPack"], line_["price"], line_["check"]) == (4, 250, 6, False)
    assert (scan["kind"], scan["failed"], scan["files"][0]["name"], len(scan["lines"])) == ("invoice", False, "n.pdf", 2)
    assert (await balance(store, "1:s0"))["onHand"] == 100
    body = {**receipt(), "invoiceNo": "512", "lines": view["lines"]}
    assert await store.no("PUT", f"/stock/receipts/{d['id']}", body) == (422, "Виберіть позицію: Стакан білий")

    # the waybill for the same goods: less has come
    ai.answer = {**READ, "kind": "waybill", "number": "8907", "lines": [{**READ["lines"][0], "qty": 3, "sum": 3750, "sure": False}]}
    way = (await send()).json()
    view = await store("GET", f"/stock/receipts/{way['id']}")
    assert view["lines"][0]["check"] and view["related"]["number"] == "ПН-1"
    assert view["related"]["missing"] == ["Папір 200 · SRA3 · 250 арк", "Стакан білий · 36 шт"]
    merged = await store("POST", f"/stock/receipts/{way['id']}/merge")
    assert merged["id"] == d["id"]
    view = await store("GET", f"/stock/receipts/{d['id']}")
    assert (view["invoiceNo"], len(view["scan"]["files"]), view["comment"].split("\n")[0]) == ("8907", 2, "Рахунок 512")
    assert (await store.no("GET", f"/stock/receipts/{way['id']}"))[0] == 404
    # posted: the words of the supplier are remembered, the guess of the model is not needed
    await store("PUT", f"/stock/receipts/{d['id']}", {**receipt(), "lines": [{**x, "perPack": 200, "check": False} for x in view["lines"]]})
    text = READ["lines"][0]["text"].upper().replace(" 250 АРК", " 250  арк.")
    ai.answer = {**READ, "lines": [{**READ["lines"][0], "text": text, "item": None}]}
    view = await store("GET", f"/stock/receipts/{(await send()).json()['id']}")
    assert (view["lines"][0]["itemId"], view["lines"][0]["perPack"], view["lines"][0]["check"]) == (1, 200, False)

    ai.answer = None
    view = await store("GET", f"/stock/receipts/{(await send(branchId=store.home)).json()['id']}")
    assert view["scan"]["failed"] and view["lines"] == [] and len(view["scan"]["files"]) == 1


async def test_the_request_to_the_model(monkeypatch):
    """No key is needed: the client of the service is replaced."""
    asked = {}

    class Block:
        type = "text"
        text = json.dumps(READ)

    class Answer:
        stop_reason, content = "end_turn", [Block]

    class Client:
        def __init__(self, **x):
            asked["client"] = x
            self.messages = self

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            pass

        async def create(self, **x):
            asked["body"] = x
            return Answer

    monkeypatch.setattr(invoice_reader.anthropic, "AsyncAnthropic", Client)
    page = invoice_reader.ScanPage(type="application/pdf", data=b"x")
    r = await invoice_reader.read("k", "haiku", [page], ["Папірус"], [("1:s0", "Папір")])
    assert r.number == "512" and asked["client"]["api_key"] == "k" and asked["body"]["model"] == "claude-haiku-5-5"
    assert [b["type"] for b in asked["body"]["messages"][0]["content"]] == ["document", "text"]
    schema = asked["body"]["output_config"]["format"]["schema"]
    assert schema["additionalProperties"] is False and set(schema["required"]) == set(schema["properties"])
    Answer.stop_reason = "refusal"
    assert await invoice_reader.read("k", "haiku", [page], [], []) is None
    asked.clear()
    # the model on the own server and the photos of an iPhone are not read, nothing is sent
    assert await invoice_reader.read("k", "local", [page], [], []) is None
    assert await invoice_reader.read("k", "haiku", [page.model_copy(update={"type": "image/heic"})], [], []) is None
    assert not asked
