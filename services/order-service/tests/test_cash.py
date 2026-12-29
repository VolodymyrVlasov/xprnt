"""«Каса»: receipts, returns, shifts, connections. The register is played by `Kasa`: it follows the documentation of
Вчасно.Каса, no request leaves the tests."""
import asyncio
import json
import os
import re
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select, update

from src.dependencies import get_db
from src.main import app
from src.models.money import CashShifts, MoneyConnections, Receipts
from src.models.order import Orders
from src.services import receipts
from src.services.access import utcnow
from tests.conftest import branch, staff_of
from tests.test_orders import calculator, line, shop  # noqa: F401

KEY = "kasa-token-1234567890"
THREE = [line(name=f"Виріб {n}", params="", qty=100, price=p) for n, p in enumerate((400, 480, 600))]


class Kasa:
    """A cloud register: keeps the tags, the drawer and the shift, checks that the rows meet the sum."""

    def __init__(self):
        self.tags: dict[str, dict] = {}
        self.asked: list[dict] = []
        self.sent: list[dict] = []
        self.cabinet: dict[str, dict] = {}
        self.safe, self.shift, self.opened, self.n = 0.0, 45, False, 0
        self.fail = None  # "lost" — carried out, no answer; "away" — not reached; (code, action) — refused
        self.fiscal, self.edrpou, self.fisid = 0, "", "4000000001"

    def answer(self, r: httpx.Request) -> httpx.Response:
        if r.url.host != "kasa.vchasno.ua":
            raise httpx.ConnectError("no", request=r)
        if r.method == "GET":
            found = self.cabinet.get(r.url.path.removeprefix("/c/").removesuffix(".json"))
            return httpx.Response(200, json=found) if found else httpx.Response(400, json={"code": 1011, "reason": "Чек не знайдено"})
        body = json.loads(r.content)
        if r.url.path == "/api/v3/notifications/checks":
            self.sent.append(body)
            return httpx.Response(200, json={**body, "check_id": "1"})
        if self.fail == "away":
            raise httpx.ConnectError("no", request=r)
        if r.headers["Authorization"] != KEY:
            return httpx.Response(200, json={"res": 401, "res_action": 3, "errortxt": "Unauthorized"})
        self.asked.append(body)
        out = self.run(body)
        if self.fail == "lost":
            raise httpx.ReadTimeout("late", request=r)
        return httpx.Response(200, json=out)

    def run(self, body: dict) -> dict:
        f, tag = body["fiscal"], body.get("tag")
        task = f["task"]
        if task == 18:
            info = {"fisid": self.fisid, "isFis": self.fiscal, "edrpou": self.edrpou, "shift_status": int(self.opened), "safe": self.safe}
            return {"res": 0, "res_action": 0, "info": info}
        if isinstance(self.fail, tuple):
            return {"res": self.fail[0], "res_action": self.fail[1], "errortxt": "Помилка каси"}
        if tag in self.tags:
            return self.tags[tag]
        if task == 11 and not self.opened:
            return {"res": 2007, "res_action": 3, "errortxt": "Зміну не відкрито"}
        if task in (1, 2):
            c = f["receipt"]
            for x in c["rows"]:
                assert round(x["price"] * x["cnt"], 2) == x["cost"]
            assert round(sum(x["cost"] for x in c["rows"]), 2) == c["sum"] == sum(p["sum"] for p in c["pays"])
            if c["pays"][0]["type"] == 0:
                self.safe += c["sum"] if task == 1 else -c["sum"]
        if task in (3, 4):
            self.safe += f["cash"]["sum"] if task == 3 else -f["cash"]["sum"]
        if task != 11 and not self.opened:
            self.opened, self.shift = True, self.shift + 1
        self.n += 1
        info = {"task": task, "doccode": f"TEST_aB-{self.n:04d}", "dt": utcnow().astimezone(receipts.KYIV).strftime("%Y%m%d%H%M%S"),
                "safe": self.safe, "shift_link": self.shift, "dtype": 0}
        if task == 11:
            self.opened = False
        self.tags[tag] = {"res": 0, "res_action": 0, "errortxt": "", "info": info}
        return self.tags[tag]


@pytest.fixture
def kasa(monkeypatch) -> Kasa:
    k, real = Kasa(), httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **x: real(**({"transport": httpx.MockTransport(k.answer)} | x)))
    return k


@pytest.fixture
async def till(shop, kasa):  # noqa: F811
    """The shop with a register connected and an order of three items: 400 + 480 + 600."""
    shop.branch = (await shop("GET", "/branches"))[0]["id"]
    shop.form = {**shop.form, "payment_method": "cash", "items": THREE}
    shop.register = f"/payment-settings/{shop.company}/prro"
    shop.at = f"/fiscal/shifts/{shop.company}/{shop.branch}"
    s = await shop("PUT", f"{shop.register}?branchId={shop.branch}", {"key": KEY, "name": "Каса офісу", "test": True})
    assert s["registers"][f"{shop.company}:{shop.branch}"] | {"error": None} == {
        "state": "on", "keyEnd": "7890", "name": "Каса офісу", "test": True, "account": None, "from": None, "error": None}

    async def pay(ref="O-0001", method="cash", amount=1480, code=201, **x):
        return await shop("POST", f"/orders/{ref}/payments", {"method": method, "amount": amount, "receipt": True, **x}, code)

    async def give(items: dict, ref="O-0001", **x):
        ids = [i["id"] for i in (await shop("GET", f"/orders/{ref}"))["items"]]
        body = {"items": [{"id": ids[n] if isinstance(n, int) else n, "quantity": q} for n, q in items.items()], "reason": "Брак", **x}
        r = await shop.api.post(f"/orders/{ref}/return", json=body, headers=shop.headers)
        return r.json() if r.status_code == 201 else r.json()["detail"]

    shop.pay, shop.give = pay, give
    await shop.order()
    return shop




async def stored(model=Receipts) -> list:
    async for db in app.dependency_overrides[get_db]():
        found = list((await db.execute(select(model))).scalars())
    return found


async def by_itself(*steps) -> None:
    async for db in app.dependency_overrides[get_db]():
        for step in steps:
            await step(db)


async def change(model, **values) -> None:
    async for db in app.dependency_overrides[get_db]():
        await db.execute(update(model).values(**values))
        await db.commit()


async def test_cash_with_a_receipt(till, kasa):
    r = await till.pay(key="k", send=True)
    m, x = r["money"], r["receipt"]
    assert (m["received"], m["fiscalized"], m["missing"], m["due"]) == (1480, 1480, 0, 0)
    assert (x["state"], x["number"], x["posting"]["manual"], x["posting"]["author"]) == ("done", "TEST_aB-0001", True, x["posting"]["author"])
    sent = kasa.asked[-1]
    assert sent["userinfo"] == {"phone": "+380671112233"} and sent["tag"] == x["tag"] and x["sentAt"]
    assert [(i["name"], i["cnt"], i["price"], i["taxgrp"]) for i in sent["fiscal"]["receipt"]["rows"]] == [
        ("Виріб 0", 100, 4, 2), ("Виріб 1", 100, 4.8, 2), ("Виріб 2", 100, 6, 2)]
    # the same form once more: one payment, one receipt, no request
    n = len(kasa.asked)
    again = await till.pay(key="k")
    assert (len(again["money"]["payments"]), len(again["money"]["receipts"]), len(kasa.asked)) == (1, 1, n)
    view = await till("GET", f"/fiscal/receipts/{x['id']}")
    assert (view["register"], view["shiftNumber"], view["orderNumber"], view["returnable"], view["vat"]) == ("Каса офісу", 46, "O-0001", 1480, None)
    assert view["payment"]["number"] == "НР-00001" and len(view["lines"]) == 3
    assert (await till("GET", f"/print-forms/receipts/{x['id']}"))["receipts"][0]["id"] == x["id"]
    assert (await till("GET", "/print-forms/documents?refs=O-0001"))["docs"][0]["receipts"][0]["number"] == "TEST_aB-0001"
    await till("POST", f"/fiscal/receipts/{x['id']}/send")
    assert kasa.sent == [{"recipient": "+380671112233", "channel": "cascade", "check": "TEST_aB-0001"}]


async def test_an_answer_is_lost(till, kasa):
    """The worst case: the receipt is issued, and we do not know it."""
    kasa.fail = "lost"
    r = (await till.pay())["receipt"]
    assert (r["state"], r["number"], r["error"]["text"]) == ("error", None, "Вчасно.Каса не відповідає")
    assert (await till("GET", "/fiscal/receipts/errors/count")) == {"count": 1}
    kasa.fail = None
    o = (await till("GET", "/orders/O-0001/money"))
    # nothing may change until the register answers
    other = {"orderId": o["orderId"], "method": "card", "amount": 1480, "reason": "x"}
    assert (await till.no("POST", "/fiscal/receipts", other))[0] == 409
    assert "ще не відповіла" in (await till.no("POST", f"/payments/{o['payments'][0]['id']}/cancel", {"reason": "x"}))[1]
    # a request that has not left the server says nothing about the first one
    kasa.fail = "away"
    await till("POST", f"/fiscal/receipts/{r['id']}/retry")
    kasa.fail = None
    assert (await till.no("POST", "/fiscal/receipts", other))[0] == 409
    # it repeats by itself with the same tag: the register gives the same receipt
    await by_itself(receipts.repeat_failed)
    assert (await till("GET", f"/fiscal/receipts/{r['id']}"))["state"] == "error"
    await change(Receipts, retry_at=utcnow() - timedelta(minutes=1))
    await by_itself(receipts.repeat_failed)
    done = await till("GET", f"/fiscal/receipts/{r['id']}")
    assert (done["state"], done["number"], done["posting"]["author"], kasa.n) == ("done", "TEST_aB-0001", "Система", 1)
    assert [a["ok"] for a in done["attempts"]] == [True, False, False]
    assert "уже фіскалізовано" in (await till.no("POST", f"/fiscal/receipts/{r['id']}/retry"))[1]


async def test_a_refused_receipt_is_changed_or_dropped(till, kasa):
    kasa.fail = (1001, 3)
    r = (await till.pay())["receipt"]
    assert (r["error"], (await stored())[0].retry_at) == ({"code": 1001, "text": "Помилка каси"}, None)
    kasa.fail = None
    order = (await till("GET", "/orders/O-0001"))["id"]
    # another content is another request, but the same document
    x = await till("POST", "/fiscal/receipts", {"orderId": order, "method": "card", "amount": 1480, "reason": "Термінал"}, 201)
    assert (x["id"], x["state"], x["method"]) == (r["id"], "done", "card") and x["tag"] != r["tag"]
    assert "Чек уже є" in (await till.no("POST", "/fiscal/receipts", {"orderId": order, "method": "cash", "amount": 1}))[1]
    # a payment canceled before its receipt takes the receipt away
    await till.order()
    kasa.fail = (1001, 3)
    p = (await till.pay("O-0002"))["money"]["payments"][0]["id"]
    await till("POST", f"/payments/{p}/cancel", {"reason": "Не те"})
    assert len(await stored()) == 1


@pytest.mark.skipif(not os.getenv("TEST_DB_URL"), reason="locks of the rows need PostgreSQL")
async def test_everything_at_once(till, kasa):
    """Two cashiers and an impatient one: one payment, one receipt, one return."""
    paid = await asyncio.gather(*(till.pay(key="k") for _ in range(5)))
    assert len({r["receipt"]["id"] for r in paid}) == 1 and kasa.n == 1
    p = paid[0]["money"]["payments"][0]["id"]
    returns = await asyncio.gather(*(till.give({0: 100, 1: 100, 2: 100}, key="r") for _ in range(3)), till.no("POST", f"/payments/{p}/cancel", {"reason": "x"}))
    assert len({r[0]["id"] for r in returns[:3]}) == 1 and kasa.n == 2 and returns[3][0] == 409
    await till.order()
    kasa.fail = "lost"
    r = (await till.pay("O-0002"))["receipt"]
    kasa.fail = None
    retry = [till.api.post(f"/fiscal/receipts/{r['id']}/retry", headers=till.headers) for _ in range(4)]
    codes = [x.status_code for x in await asyncio.gather(*retry, by_itself(receipts.repeat_failed), return_exceptions=False) if x]
    assert set(codes) <= {200, 409} and kasa.n == 3


async def test_no_receipt_without_money(till, kasa):
    order = (await till("GET", "/orders/O-0001"))["id"]
    sale = {"orderId": order, "method": "cash", "amount": 1480}
    assert (await till.no("POST", "/fiscal/receipts", sale))[1] == "Спершу проведіть оплату"
    await till.pay(method="bank")
    assert (await till.no("POST", "/fiscal/receipts", sale))[1] == "Переказ на рахунок чека не потребує"
    assert not [x for x in kasa.asked if x["fiscal"]["task"] == 1]


async def test_payment_with_a_receipt_is_not_canceled(till):
    p = (await till.pay())["money"]["payments"][0]["id"]
    assert (await till.no("POST", f"/payments/{p}/cancel", {"reason": "x"}))[1] == "На цю оплату є чек: спершу проведіть чек повернення"


async def test_return_by_items(till, kasa):
    async def limit():
        return (await till("GET", "/references/organizations"))[0]["limitLeft"]

    before = await limit()
    sale = (await till.pay())["receipt"]
    assert before - await limit() == 1480
    assert [await till.give(x) for x in ({}, {1: 101}, {"x": 1})] == [
        "Виберіть вироби", "Виріб 1: повернути можна до 100 шт", "Виробу немає в замовленні"]
    [first] = await till.give({1: 100}, key="r")
    assert await till.give({1: 100}, key="r") == [first]
    assert (first["amount"], first["state"], first["sourceId"]) == (480, "done", sale["id"])
    assert [(x["name"], x["quantity"], x["sum"]) for x in first["returned"]] == [("Виріб 1", 100, 480)]
    m = await till("GET", "/orders/O-0001/money")
    assert (m["fiscalized"], m["refunded"], m["missing"], m["payments"][0]["refunds"][0]["number"]) == (1000, 480, 0, "ПП-00001")
    assert (await till("GET", f"/fiscal/receipts/{sale['id']}"))["returnable"] == 1000
    assert (await till("GET", "/orders/O-0001"))["payment_status"] == "paid"
    assert await till.give({1: 1}) == "Виріб 1: уже повернено"
    assert (await till.give({0: 25}))[0]["amount"] == 100
    assert (await till.give({0: 75, 2: 100}))[0]["amount"] == 900
    assert (await till("GET", "/orders/O-0001"))["payment_status"] == "refunded" and kasa.safe == 0
    assert await till.give({0: 1}) == "Чек уже повернено"
    r = await till("GET", "/orders/O-0001/related")
    assert r["summary"] == {"received": 1480, "refunded": 1480, "balance": 0, "fiscalized": 0, "carried": 0}
    assert [(x["type"], len(x["children"])) for x in r["tree"]] == [("payment", 3), ("fiscal", 3)]
    assert await limit() == before


async def test_return_of_unused_materials(till):
    await till.order()
    await till.pay("O-0002", "card")
    ids = [i["id"] for i in (await till("GET", "/orders/O-0002"))["items"]]
    await change(Orders, status="paid")
    assert {x["made"] for x in (await till("GET", "/orders/O-0002/returnable"))["lines"]} == {"new"}

    async def give(n, quantity, materials):
        r = await till.api.post("/orders/O-0002/return", headers=till.headers, json={
            "items": [{"id": ids[n], "quantity": quantity, "materials": materials}], "reason": "Клієнт відмовився"})
        return r.json() if r.status_code == 201 else r.json()["detail"]

    assert "лише за розпочатий виріб" in await give(1, 0, 50)
    await change(Orders, status="canceled", canceled_from="printing")
    assert "до 240,00" in await give(1, 50, 240.01)
    assert "вкажіть кількість" in await give(1, 0, 0)
    [r] = await give(1, 50, 100)
    assert (r["amount"], [(x["quantity"], x["sum"], x["materials"]) for x in r["returned"]]) == (340, [(50, 240, None), (0, 100, True)])
    row = (await till("GET", "/orders/O-0002/returnable"))["lines"][1]
    assert (row["left"], row["rest"]) == (50, 140)
    assert "до 140,00" in await give(1, 0, 141)
    assert (await till.give({1: 50}, "O-0002"))[0]["amount"] == 140
    assert (await till.give({0: 100, 2: 100}, "O-0002"))[0]["amount"] == 1000


async def test_kopecks_meet(till, kasa):
    await till.order(discount=480)
    r = await till.pay("O-0002", "card", 1000)
    assert r["receipt"]["amount"] == 1000
    # 270,27 is not 100 equal prices: such a line goes as one set
    assert [(x["name"], x["cnt"]) for x in kasa.asked[-1]["fiscal"]["receipt"]["rows"]][0] == ("Виріб 0, 100 шт", 1)
    assert (await till.give({0: 100}, "O-0002"))[0]["amount"] == 270.27
    assert (await till.give({1: 100, 2: 100}, "O-0002"))[0]["amount"] == 729.73


async def test_drawer_and_shift(till, kasa):
    cash = lambda kind, amount, **x: till("POST", f"{till.at}/cash", {"kind": kind, "amount": amount, "comment": "Розмін", **x}, 201)  # noqa: E731
    r = await cash("cashIn", 500, key="c")
    assert (r["kind"], r["orderNumber"], (await cash("cashIn", 500, key="c"))["id"]) == ("cashIn", None, r["id"])
    await till.pay()
    [s] = await till("GET", "/fiscal/shifts")
    assert (s["drawer"], s["register"], s["shift"]["number"], s["shift"]["count"], s["shift"]["cash"], s["shift"]["cashIn"]) == (1980, "Каса офісу", 46, 1, 1480, 500)
    assert s["limitLeft"] and s["shift"]["closed"] is None
    assert (await till.no("POST", f"{till.at}/cash", {"kind": "cashOut", "amount": 1981}))[1] == "У касі лише 1\u00a0980,00\u00a0₴"
    await cash("cashOut", 1900)
    assert "У касі лише" in await till.give({1: 100})
    # money put in through the cabinet of the register is seen before a refusal
    kasa.safe += 1000
    assert (await till.give({1: 100}))[0]["state"] == "done"
    assert (await till.no("PUT", "/modules/kasa", {"enabled": False}))[1] == "Спершу закрийте зміну"
    assert (await till("GET", "/modules/kasa/impact"))["blocked"]
    assert (await till.no("DELETE", f"{till.register}?branchId={till.branch}"))[1] == "Спершу закрийте зміну"
    closed = await till("POST", f"{till.at}/close")
    assert (closed["drawer"], closed["closed"]["manual"], closed["returned"]) == (600, True, 480)
    assert (await till.no("POST", f"{till.at}/close"))[1] == "Зміну вже закрито"
    assert (await till("GET", "/fiscal/shifts/closed"))["items"][0]["id"] == closed["id"]
    assert (await till("GET", "/fiscal/shifts"))[0]["drawer"] == 600


async def test_shift_closed_in_the_cabinet_and_by_the_clock(till, kasa):
    await till.pay()
    kasa.opened = False
    await till.order()
    await till.pay("O-0002")
    [old] = (await till("GET", "/fiscal/shifts/closed"))["items"]
    assert (old["number"], old["closed"]["author"], (await till("GET", "/fiscal/shifts"))[0]["shift"]["number"]) == (46, "Система", 47)
    # yesterday's shift is closed at night
    await by_itself(receipts.close_daily)
    assert kasa.opened
    await change(CashShifts, opened_at=utcnow() - timedelta(days=2))
    await by_itself(receipts.close_daily)
    assert not kasa.opened and (await till("GET", "/fiscal/shifts"))[0]["shift"] is None


async def test_cash_that_was_refused_leaves_nothing(till, kasa):
    kasa.fail = (1019, 3)
    assert await till.no("POST", f"{till.at}/cash", {"kind": "cashIn", "amount": 5}) == (409, "Каса недоступна: Помилка каси")
    assert await stored() == []
    kasa.fail = "lost"
    r = await till("POST", f"{till.at}/cash", {"kind": "cashIn", "amount": 5}, 201)
    assert r["state"] == "error"
    kasa.fail = None
    assert "спершу повторіть" in (await till.no("POST", f"{till.at}/cash", {"kind": "cashIn", "amount": 5}))[1]
    assert (await till("POST", f"/fiscal/receipts/{r['id']}/retry"))["state"] == "done" and kasa.safe == 5


async def test_receipt_from_the_cabinet(till, kasa):
    kasa.fail = (1062, 3)
    r = (await till.pay())["receipt"]
    order, number = r["orderId"], "K0-Ab_cdefgh"
    found = lambda: till.no("GET", f"/fiscal/lookup?orderId={order}&number={number}")  # noqa: E731
    assert (await found())[1] == "Чек не знайдено у Вчасно.Касі"
    kasa.cabinet[number] = {"rro_fiscal_number": "777", "check_flow": 0, "data": {"close": {"sum": "1480.00"}}}
    assert (await found())[1] == "Цей чек видано іншою касою"
    kasa.cabinet[number]["rro_fiscal_number"] = kasa.fisid
    assert await till("GET", f"/fiscal/lookup?orderId={order}&number={number}") == {"number": number, "amount": 1480, "register": "Каса офісу"}
    body = {"orderId": order, "number": number, "at": utcnow().isoformat(), "reason": "Фіскалізовано в кабінеті", "key": "o"}
    x = await till("POST", "/fiscal/receipts/outside", body, 201)
    assert (x["id"], x["state"], x["outside"], x["number"], x["amount"]) == (r["id"], "done", True, number, 1480)
    assert (await till("POST", "/fiscal/receipts/outside", body, 201))["id"] == r["id"]
    await till.order()
    await till("POST", "/orders/O-0002/payments", {"method": "cash", "amount": 1480}, 201)
    second = (await till("GET", "/orders/O-0002"))["id"]
    assert (await till.no("GET", f"/fiscal/lookup?orderId={second}&number={number}"))[1] == "Чек уже внесено: O-0001"


async def test_connection_is_checked(till, kasa, shop):  # noqa: F811
    other = (await shop("PUT", "/branches/new", branch()))
    second = other["id"] if "id" in other else next(b["id"] for b in await shop("GET", "/branches") if b["id"] != shop.branch)
    put = lambda b, where=second: shop.no("PUT", f"{shop.register}?branchId={where}", b)  # noqa: E731
    form = {"key": KEY, "name": "Друга", "test": True}
    assert await put(form) == (422, "Цю касу вже підключено")
    assert await put({**form, "key": "wrong-key-1"}) == (422, "Вчасно.Каса не приймає ключ")
    assert (await put({**form, "key": ""}))[1] == "Вкажіть ключ"
    assert "тестова каса" in (await put({**form, "test": False}))[1]
    kasa.fiscal, kasa.edrpou = 1, "3184710691"
    assert "справжня каса" in (await put(form))[1]
    assert (await shop("POST", f"{shop.register}/check?branchId={second}", {**form, "test": False, "key": ""})) == {"ok": False, "text": "Вкажіть ключ"}
    assert (await shop.no("PUT", f"/payment-settings/{shop.company}/prro", form))[0] == 404
    text = json.dumps([await shop("GET", p) for p in ("/payment-settings", "/modules", "/fiscal/shifts")])
    assert KEY not in text
    # the module follows its connections
    state = lambda: shop("GET", "/modules")  # noqa: E731
    assert next(m["state"] for m in await state() if m["id"] == "kasa") == "works"
    kasa.fail = "away"
    assert not (await shop("POST", "/modules/kasa/check"))["ok"]
    assert next(m["state"] for m in await state() if m["id"] == "kasa") == "silent"
    assert (await shop("GET", "/payment-settings"))["registers"][f"{shop.company}:{shop.branch}"]["state"] == "error"
    kasa.fail = None
    await shop("DELETE", f"{shop.register}?branchId={shop.branch}")
    assert (await shop("GET", "/payment-settings"))["registers"] == {} and "kasa" not in await shop("GET", "/modules/active")
    assert await stored(MoneyConnections) == []


async def test_switched_off(till, kasa):
    await till("PUT", "/modules/kasa", {"enabled": False})
    r = await till.pay()
    assert (r["receipt"], r["money"]["missing"]) == (None, 1480)
    assert not [x for x in kasa.asked if x["fiscal"]["task"] == 1]
    await till("PUT", "/modules/terminal", {"enabled": False})
    await till.order()
    assert "card" not in (await till("GET", "/orders/O-0002/money"))["ways"]
    assert (await till.no("POST", "/orders/O-0002/payments", {"method": "card", "amount": 1480}))[1] == "Термінал: модуль вимкнено"


async def test_rules(till):
    rules = (await till("GET", "/payment-settings"))["rules"]
    assert rules["closeAt"] == "23:50" and rules["sendReceipt"]
    assert (await till.no("PUT", "/payment-settings", {**rules, "pollMinutes": 0}))[0] == 422
    assert (await till.no("PUT", "/payment-settings", {**rules, "closeAt": "25:00"}))[0] == 422
    assert (await till("PUT", "/payment-settings", {**rules, "sendReceipt": False}))["rules"]["sendReceipt"] is False
    assert (await till.pay())["receipt"]["sentAt"] is None


async def test_journal(till, kasa):
    await till.pay()
    await till("POST", f"{till.at}/cash", {"kind": "cashIn", "amount": 5}, 201)
    await till.order()
    kasa.fail = (1001, 3)
    await till.pay("O-0002", "card")
    j = await till("GET", "/fiscal/receipts?tab=all")
    assert [x["state"] for x in j["items"]] == ["error", "done", "done"] and (j["total"], j["next_cursor"]) == (3, None)
    assert j["facets"] == {"companies": {till.company: 3}, "methods": {"cash": 1, "card": 1, "service": 1}, "states": {"done": 2, "error": 1}, "by": {"system": 0, "manual": 3}}
    n = lambda q: till("GET", f"/fiscal/receipts?{q}")  # noqa: E731
    for q, total in (("tab=errors", 1), ("methods=service", 1), ("methods=none", 0), ("states=done", 2), ("by=system", 0), ("q=O-0001", 1),
                     ("q=Платник", 2), ("q=TEST_aB", 2), ("q=1 480", 2), ("from=2020-01-01&to=2020-02-01", 0), ("companies=none", 0)):
        assert (q, (await n(q))["total"]) == (q, total)
    page = await n("limit=2")
    assert page["next_cursor"] == "2" and len((await n("limit=2&cursor=2"))["items"]) == 1


async def test_orders_of_the_cashier(till, kasa):
    for _ in range(2):
        await till.order()
    await till("POST", "/orders/O-0002/payments", {"method": "cash", "amount": 1480}, 201)
    await till.pay("O-0003")
    await till.order(as_quote=True)
    pay = await till("GET", "/pos/orders?tab=pay")
    # money without a receipt first; a quote and a finished order do not wait
    assert [(x["number"], x["amount"]) for x in pay["items"]] == [("O-0002", 1480), ("O-0001", 1480)]
    assert [x["number"] for x in (await till("GET", "/pos/orders?tab=receipts"))["items"]] == ["O-0003"]
    assert (await till("GET", "/pos/orders?q=067 111"))["total"] == 4
    assert [x["number"] for x in (await till("GET", "/pos/orders?q=o-0003"))["items"]] == ["O-0003"]
    one = await till("GET", "/pos/orders/O-0002")
    assert (one["phone"], one["money"]["missing"], len(one["items"]), one["mergedNumber"]) == ("+380671112233", 1480, 3, None)
    assert [x["number"] for x in await till("GET", "/fiscal/orders")] == ["O-0002"]
    assert [x["number"] for x in await till("GET", "/fiscal/orders?q=O-000")] == ["O-0002", "O-0003"]


async def test_who_may(api, boss, till):
    _, his = await staff_of(api, boss, "manager")
    _, hers = await staff_of(api, boss, "prepress")
    ask = lambda method, path, who: api.request(method, path, json={}, headers=who)  # noqa: E731
    for path in ("/payment-settings",):
        assert (await ask("GET", path, his)).status_code == 403
    shifts = (await ask("GET", "/fiscal/shifts", his)).json()
    assert shifts and "limitLeft" not in shifts[0]
    for method, path in (("GET", "/fiscal/receipts"), ("GET", "/pos/orders"), ("POST", f"{till.at}/close"), ("POST", "/orders/O-0001/return"), ("GET", "/fiscal/shifts")):
        assert (await ask(method, path, hers)).status_code == 403, path
        assert (await ask(method, path, {})).status_code in (401, 403), path


def test_texts_say_fiscalize():
    text = open(receipts.__file__, encoding="utf-8").read()
    assert not re.search(r"проби(то|ти|в)", text)
