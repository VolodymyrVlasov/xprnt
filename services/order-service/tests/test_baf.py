"""Import from BAF: what it writes beside the records entered by hand, its cancelling, old orders made new and their money."""
import uuid

import pytest
from sqlalchemy import select, text

from src.database import Base
from src.dependencies import get_db
from src.main import app
from src.schemas.baf import ImportBody
from src.services import baf_jobs
from tests.conftest import staff_of
from tests.test_cash import THREE, kasa, stored, till  # noqa: F401
from tests.test_catalog import call, paper  # noqa: F401
from tests.test_orders import Shop, calculator, line, shop  # noqa: F401

# what an import may leave behind after it is cancelled: its journal and the histories
OWN = {"baf_imports", "baf_import_rows", "client_events", "number_counters"}


@pytest.fixture(autouse=True)
async def foreign_keys(api):
    """SQLite checks them only when asked; PostgreSQL always does, and the import writes many tables at once."""
    async with api.sessions() as db:
        if db.get_bind().dialect.name == "sqlite":
            await db.execute(text("PRAGMA foreign_keys=ON"))


async def test_a_new_contact_with_its_company_and_a_new_supplier(shop, call, paper):  # noqa: F811
    b = body(paper["id"], suppliers=[], orders=[])
    b["clients"] = [{
        "key": "c", "bafCode": "000009", "contact": {"first": "Марія", "last": "Зразкова", "phones": ["0500000012"]},
        "company": {"name": "ФОП Зразкова", "code": "1234567890"},
    }]
    b["items"][0]["supplier"] = "Новий постачальник"
    r = await shop("POST", "/baf/import", b)
    assert [c[0] for c in counts(r)] == [1, 0, 1, 0]
    await shop("POST", f"/baf/imports/{r['id']}/undo")


async def snapshot() -> dict:
    """Every row of every table, without the time of the last change."""
    out = {}
    async for db in app.dependency_overrides[get_db]():
        for table in Base.metadata.sorted_tables:
            if table.name in OWN:
                continue
            rows = [{k: v for k, v in r._mapping.items() if k != "updatedAt"} for r in (await db.execute(select(table))).all()]
            out[table.name] = sorted(rows, key=repr)
    return out


def body(group: str, **x) -> dict:
    return {
        "key": uuid.uuid4().hex, "files": ["clients.csv", "items.csv", "orders.csv"],
        "clients": [
            {"key": "c1", "bafCode": "000001", "note": "Друзі", "contact": {"first": "Олена", "last": "Зразкова", "phones": ["050 111 22 33"], "email": "o@test.example"}},
            {"key": "c2", "bafCode": "000002", "company": {"name": "ТОВ «Зразок»", "code": "12345678", "address": "Тестова, 2"}},
        ],
        "suppliers": [{"key": "s1", "name": "Постач"}],
        "items": [{"key": "i1", "bafCode": "N-1", "name": "Крейдований 300", "groupId": group, "carrier": "sheet", "w": 320, "h": 450, "cost": 7.5, "stock": 40, "supplier": "Постач"}],
        "orders": [
            order_row("Ф-1", client={"row": "c1"}, total=1500, paid=500, open=True, method="cash"),
            order_row("Ф-2", client={"row": "c2"}, total=900, paid=900, open=False, method="bank", date="2026-05-05T09:00"),
        ],
        **x,
    }


def order_row(number: str, **x) -> dict:
    return {
        "key": number, "number": number, "date": "2026-12-01T12:30", "state": "У роботі", "payment": "Частково",
        "manager": "Ірина", "lines": [{"name": "Візитки матові", "qty": 1000, "unit": "шт", "price": 1.5, "sum": 1500}], **x,
    }


def counts(r: dict) -> list[tuple[int, int, int, int]]:
    return [(c["created"], c["updated"], c["same"], c["skipped"]) for c in (r[k] for k in ("clients", "suppliers", "items", "orders"))]


async def test_import_beside_records_entered_by_hand_and_its_cancelling(shop, call, paper):  # noqa: F811
    await shop.order()
    await call("POST", "/nomenclature/items", {"name": "Свій папір", "groupId": paper["id"], "carrier": "sheet", "cost": {"value": 3, "currency": "UAH"}, "sizes": [{"id": "s0", "w": 320, "h": 450, "stock": 7}]}, 201)
    before = await snapshot()

    b = body(paper["id"])
    seen = await shop("POST", "/baf/preview", b)
    assert counts(seen) == [(2, 0, 0, 0), (1, 0, 0, 0), (1, 0, 0, 0), (2, 0, 0, 0)] and seen["id"] is None
    # a preview leaves nothing
    assert await snapshot() == before

    done = await shop("POST", "/baf/import", b)
    assert counts(done) == counts(seen)
    # sent twice, written once
    assert (await shop("POST", "/baf/import", b))["id"] == done["id"]
    again = await shop("POST", "/baf/import", {**b, "key": uuid.uuid4().hex})
    assert counts(again) == [(0, 0, 2, 0), (0, 0, 1, 0), (0, 0, 1, 0), (0, 0, 2, 0)]
    ix = await shop("GET", "/baf/index")
    assert sorted(x["name"] for x in ix["contacts"]) == ["Адміністратор", "Клієнт Перший", "Олена Зразкова"]
    assert sorted(ix["orders"]) == ["Ф-1|2026-12-01", "Ф-2|2026-05-05"]
    assert [x["number"] for x in await shop("GET", "/baf/orders?open=1")] == ["Ф-1"]
    olena = next(x for x in ix["contacts"] if x["name"] == "Олена Зразкова")
    [row] = await shop("GET", f"/clients/contacts/{olena['id']}/orders")
    assert (row["number"], row["status"], row["bafState"], row["total"]) == ("Ф-1", None, "У роботі", 1500)

    first, last = sorted(await shop("GET", "/baf/imports"), key=lambda x: x["at"])
    assert (first["canUndo"], last["canUndo"], last["files"]) == (False, True, b["files"])
    assert await shop.no("POST", f"/baf/imports/{first['id']}/undo") == (409, "Спершу скасуйте пізніший імпорт")
    await shop("POST", f"/baf/imports/{last['id']}/undo")
    await shop("POST", f"/baf/imports/{first['id']}/undo")
    assert await shop.no("POST", f"/baf/imports/{first['id']}/undo") == (409, "Імпорт уже скасовано")
    after = await snapshot()
    assert {k: v for k, v in after.items() if v != before[k]} == {}
    # and may be imported again
    assert counts(await shop("POST", "/baf/import", body(paper["id"]))) == counts(seen)


async def test_what_a_person_has_changed_stays(shop, call, paper):  # noqa: F811
    await shop("POST", "/baf/import", body(paper["id"]))
    company = next(x for x in (await shop("GET", "/baf/index"))["companies"] if x["name"] == "ТОВ «Зразок»")
    view = await shop("GET", f"/companies/{company['id']}")
    await shop("PUT", f"/companies/{company['id']}", {**view, "address": "Моя, 5"})
    b = body(paper["id"])
    b["clients"][1]["company"]["address"] = "Нова, 9"
    b["items"][0]["cost"] = 8
    r = await shop("POST", "/baf/import", b)
    assert counts(r)[2] == (0, 1, 0, 0) and r["totals"]["kept"] == 1
    assert (await shop("GET", f"/companies/{company['id']}"))["address"] == "Моя, 5"
    # the company was changed by the first import only, so the second one cancels while the card stays
    last = (await shop("GET", "/baf/imports"))[0]
    await shop("POST", f"/baf/imports/{last['id']}/undo")
    first = (await shop("GET", "/baf/imports"))[1]
    code, why = await shop.no("POST", f"/baf/imports/{first['id']}/undo")
    assert code == 409 and "змінено після імпорту" in why


async def test_bad_rows_are_left_out(shop, call, paper):  # noqa: F811
    b = body(paper["id"])
    b["clients"].append({"key": "c3", "bafCode": "000003", "contact": {"first": "Без", "last": "Телефону"}})
    b["items"].append({"key": "i2", "bafCode": "N-2", "name": "Без групи", "carrier": "sheet"})
    b["orders"].append(order_row("Ф-3", client={"row": "c3"}, total=10, open=True))
    b["orders"].append(order_row("Ф-4", client={"row": "c1"}, total=1e30, open=True))
    r = await shop("POST", "/baf/import", b)
    assert [c[3] for c in counts(r)] == [1, 0, 1, 2]
    assert [n["text"] for n in r["notes"] if n["kind"] == "skipped"] == ["Немає телефону", "Виберіть групу", "Клієнт не імпортується", "Перевірте суму й оплату"]


async def imported(shop, group: str) -> dict:
    await shop("POST", "/baf/import", body(group))
    return {o["number"]: o for o in await shop("GET", "/baf/orders")}


def from_old(shop, old: dict, **x) -> dict:  # noqa: F811
    return {**shop.form, "contact_id": old["contactId"], "payer_company_id": None, "baf_order_id": old["id"], **x}


async def test_rows_without_a_code_get_one_and_are_found_again(shop, call, paper):  # noqa: F811
    def items(*rows) -> dict:
        base = {"groupId": paper["id"], "carrier": "sheet", "w": 320, "h": 450, "cost": 2}
        return body(paper["id"], clients=[], suppliers=[], orders=[], items=[{"key": str(n), "bafCode": "", **base, **r} for n, r in enumerate(rows)])

    first = {"name": "Мат 130", "shortName": "М130", "description": "Для листівок"}
    second = {"name": "Мат 300", "article": "CM300"}
    r = await shop("POST", "/baf/import", items(first, second, first))
    assert counts(r)[2] == (2, 0, 0, 1)

    async def listed() -> dict:
        rows = (await call("GET", "/nomenclature/items?limit=500"))["items"]
        return {x["name"]: await call("GET", f"/nomenclature/items/{x['id']}") for x in rows if x["name"].startswith("Мат")}

    was = await listed()
    a, b = was["Мат 130"], was["Мат 300"]
    assert (a["bafCode"], a["article"], a["shortName"], a["description"]) == ("N-00001", "N-00001", "М130", "Для листівок")
    assert (b["bafCode"], b["article"]) == ("N-00002", "CM300")

    # found by the name and by the article; a new row takes the next code
    r = await shop("POST", "/baf/import", items({**first, "article": "CM130", "cost": 3}, {**second, "name": "Мат 300 г"}, {"name": "Мат 350"}))
    assert counts(r)[2] == (1, 1, 1, 0)
    now = await listed()
    assert (now["Мат 130"]["id"], now["Мат 130"]["article"], now["Мат 130"]["cost"]["value"]) == (a["id"], "CM130", 3)
    assert now["Мат 300"]["id"] == b["id"] and now["Мат 350"]["bafCode"] == "N-00003"


async def test_an_old_order_made_new(shop, call, paper):  # noqa: F811
    old = (await imported(shop, paper["id"]))["Ф-1"]
    o = await shop("POST", "/orders", from_old(shop, old, payment_method="cash"), 201)
    assert (o["baf"]["number"], o["baf"]["paid"], o["payment_status"], o["status"]) == ("Ф-1", 500, "pending", "pending")
    money = await shop("GET", f"/orders/{o['number']}/money")
    assert (money["received"], money["due"], money["fiscalized"], money["missing"], money["payments"]) == (500, 700, 0, 0, [])
    assert money["baf"] == {"number": "Ф-1", "paid": 500, "refunded": 0, "method": "cash"}
    code, why = await shop.no("POST", "/orders", from_old(shop, old))
    assert code == 409 and o["number"] in why
    assert await shop("GET", "/baf/orders?open=1") == []
    assert (await shop("GET", f"/baf/orders/{old['id']}"))["orderNumber"] == o["number"]
    # the rest is paid here, and the order is paid
    paid = await shop("POST", f"/orders/{o['number']}/payments", {"method": "bank", "amount": 700}, 201)
    assert (paid["money"]["received"], paid["money"]["due"]) == (1200, 0)
    assert (await shop("GET", f"/orders/{o['id']}"))["payment_status"] == "paid"
    r = await shop("GET", f"/orders/{o['number']}/related")
    assert (r["summary"]["received"], r["summary"]["carried"], r["tree"][0]["type"], r["tree"][0]["amount"]) == (1200, 500, "baf", 1500)
    # the import cannot take away what an order stands on
    last = (await shop("GET", "/baf/imports"))[0]
    code, why = await shop.no("POST", f"/baf/imports/{last['id']}/undo")
    assert code == 409 and "Ф-1" in why


async def test_a_finished_order_is_paid_again_and_a_full_payment_starts_it(shop, call, paper):  # noqa: F811
    old = await imported(shop, paper["id"])
    again = await shop("POST", "/orders", from_old(shop, old["Ф-2"], contact_id=shop.contact, payment_method="bank"), 201)
    assert (again["baf"]["paid"], again["payment_status"]) == (0, "pending")
    full = {**body(paper["id"]), "orders": [order_row("Ф-9", client={"row": "c1"}, total=1200, paid=1200, open=True, method="cash")]}
    await shop("POST", "/baf/import", full)
    nine = next(x for x in await shop("GET", "/baf/orders") if x["number"] == "Ф-9")
    o = await shop("POST", "/orders", from_old(shop, nine, payment_method="cash"), 201)
    doc = await shop("GET", f"/orders/{o['id']}")
    assert (doc["payment_status"], doc["status"], doc["start_block"]) == ("paid", "execution", None)


async def test_money_of_baf_is_given_back(till, kasa, call, paper):  # noqa: F811
    """Paid 500 in cash there: a return is fiscalized here and lowers the income of the year."""
    old = (await imported(till, paper["id"]))["Ф-1"]

    async def limit():
        return (await till("GET", "/references/organizations"))[0]["limitLeft"]

    before = await limit()
    await till.pay(ref="O-0001", amount=1480)
    o = await till("POST", "/orders", from_old(till, old, items=[line()], payment_method="cash"), 201)
    assert await limit() == before - 1480
    returnable = await till("GET", f"/orders/{o['number']}/returnable")
    assert (returnable["left"], returnable["sources"]) == (500, [{"id": "baf", "number": "Ф-1", "method": "cash", "left": 500, "baf": True}])
    [receipt] = await till.give({0: 1000}, ref=o["number"], key="b")
    assert (receipt["amount"], receipt["state"], receipt["sourceId"], receipt["baf"]) == (500, "done", None, "Ф-1")
    assert await till.give({0: 1000}, ref=o["number"], key="b") == [receipt]
    money = await till("GET", f"/orders/{o['number']}/money")
    assert (money["received"], money["refunded"], money["fiscalized"], money["missing"], money["baf"]["refunded"]) == (500, 500, 0, 0, 500)
    assert (await till("GET", f"/orders/{o['id']}"))["payment_status"] == "refunded"
    assert await limit() == before - 1480 + 500


async def test_a_transfer_of_baf_is_given_back_without_a_receipt(shop, call, paper):  # noqa: F811
    await shop("POST", "/baf/import", {**body(paper["id"]), "orders": [order_row("Ф-7", client={"row": "c1"}, total=1200, paid=300, open=True, method="bank")]})
    [old] = await shop("GET", "/baf/orders")
    o = await shop("POST", "/orders", from_old(shop, old), 201)
    ids = [i["id"] for i in (await shop("GET", f"/orders/{o['number']}"))["items"]]
    give = {"items": [{"id": ids[0], "quantity": 1000}], "reason": "Передумали", "key": "t"}
    assert await shop("POST", f"/orders/{o['number']}/return", give, 201) == []
    assert await shop("POST", f"/orders/{o['number']}/return", give, 201) == []
    money = await shop("GET", f"/orders/{o['number']}/money")
    assert (money["received"], money["refunded"], money["receipts"]) == (300, 300, [])


async def test_search_finds_old_orders_until_they_are_made_new(shop, call, paper):  # noqa: F811
    old = (await imported(shop, paper["id"]))["Ф-1"]
    found = await shop("GET", "/search?q=Зразкова&limit=5")
    assert [(x["name"], x["orders"], x["sum"]) for x in found["clients"]["items"]] == [("Олена Зразкова", 1, 1500)]
    [hit] = found["orders"]["items"]
    assert (hit["number"], hit["status"], hit["state"], hit["summary"]) == ("Ф-1", None, "У роботі", "Візитки матові · 1\u00a0000 шт")
    assert (await shop("GET", "/search?q=0501112233"))["orders"]["total"] == 1
    o = await shop("POST", "/orders", from_old(shop, old), 201)
    assert [x["number"] for x in (await shop("GET", "/search?q=Зразкова"))["orders"]["items"]] == [o["number"]]
    assert (await shop("GET", "/search?q=аб"))["orders"]["total"] == 0


async def test_who_may(api, boss, shop, call, paper):  # noqa: F811
    old = (await imported(shop, paper["id"]))["Ф-1"]
    _, manager = await staff_of(api, boss, "manager")
    _, printer = await staff_of(api, boss, "prepress")
    for headers, seen in ((manager, 200), (printer, 403)):
        ask = Shop(api, headers)
        assert (await ask.no("GET", "/baf/index"))[0] == 403
        assert (await ask.no("POST", "/baf/import", body(paper["id"])))[0] == 403
        assert (await api.get("/baf/orders", headers=headers)).status_code == seen
    assert (await api.get(f"/baf/orders/{old['id']}")).status_code in (401, 403)
    hits = await Shop(api, printer)("GET", "/search?q=Зразкова")
    assert (hits["clients"]["total"], hits["orders"]["total"]) == (0, 0)


async def test_a_job_in_the_background(shop, call, paper):  # noqa: F811
    b = body(paper["id"], orders=[])
    job = await shop("POST", "/baf/jobs", {"write": False, "body": b}, code=202)
    assert (job["state"], job["write"]) == ("running", False)
    await next(iter(baf_jobs.JOBS.values())).task
    seen = await shop("GET", f"/baf/jobs/{job['id']}")
    assert seen["state"] == "done" and seen["done"] == seen["total"] == 4 and seen["result"]["id"] is None
    assert await shop("GET", "/baf/imports") == []

    job = await shop("POST", "/baf/jobs", {"write": True, "body": b}, code=202)
    await next(iter(baf_jobs.JOBS.values())).task
    done = await shop("GET", "/baf/jobs/current")
    assert done["id"] == job["id"] and done["state"] == "done" and done["result"]["id"]
    assert len(await shop("GET", "/baf/imports")) == 1
    await shop("DELETE", f"/baf/jobs/{job['id']}", code=204)
    assert await shop("GET", "/baf/jobs/current") is None
    await shop("GET", f"/baf/jobs/{job['id']}", code=404)


async def test_one_job_at_a_time(shop, call, paper):  # noqa: F811
    b = body(paper["id"], orders=[])
    me = (await shop("GET", "/users/me"))["id"]
    # still working: a task would share the only connection of the SQLite of the tests
    running = baf_jobs.JOBS[uuid.UUID(me)] = baf_jobs.Job(uuid.UUID(me), ImportBody.model_validate(b), True)
    assert (await shop("POST", "/baf/jobs", {"write": True, "body": b}, code=202))["id"] == str(running.id)
    await shop("POST", "/baf/jobs", {"write": True, "body": body(paper["id"])}, code=409)
    await shop("DELETE", f"/baf/jobs/{running.id}", code=204)
    assert (await shop("GET", "/baf/jobs/current"))["state"] == "running"
    baf_jobs.JOBS.clear()
