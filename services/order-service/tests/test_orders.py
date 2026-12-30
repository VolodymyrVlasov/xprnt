"""«Замовлення»: from the form to «Готово», the money, the rights of a worker and of another branch."""
import re
import uuid

import pytest

from src.dependencies import get_db
from src.main import app
from src.models.money import MoneyConnections
from src.schemas.constructor import CalculatedLine
from src.services import orders
from tests.conftest import branch, staff_of

IBAN = "UA620000000000000000000000001"


PRODUCT = "11111111-1111-4111-8111-111111111111"


def line(**x) -> dict:
    values = {"quantity": x.get("qty", 1000), "price": x.get("price", 1200)}
    return {
        "name": "Наліпка кругла", "params": "Ø 50 мм · 4+0 · плотерна порізка", "qty": 1000, "unit": "шт", "price": 1200,
        "discount": 0, "productId": PRODUCT, "config": {"values": values},
        "files": {"layout": None, "layouts": [{"label": "Перед", "original": "logo.pdf", "name": ""}] * 2}, **x,
    }


@pytest.fixture(autouse=True)
def calculator(monkeypatch):
    """The price is asked of the calculator; its own answers are checked in test_constructor.py."""
    async def answer(_, product_id, values):
        return CalculatedLine(
            product_id=product_id, product_name="", template_key="sheet", unit="шт", qty=values["quantity"], price=values["price"],
            materials=[{"name": "Папір", "qty": "10 арк."}], consumption=[{"itemId": 1, "qty": 10}], minutes=0,
            work={"steps": [], "dryHours": 0}, calc={"total": values["price"]},
        )
    monkeypatch.setattr(orders, "calculate_line", answer)


class Shop:
    """The API as one person."""

    def __init__(self, api, headers):
        self.api, self.headers = api, headers

    async def __call__(self, method: str, path: str, body=None, code: int = 200):
        r = await self.api.request(method, path, json=body, headers=self.headers)
        assert r.status_code == code, r.text
        return r.json() if r.content else None

    async def no(self, method: str, path: str, body=None) -> tuple[int, str]:
        r = await self.api.request(method, path, json=body, headers=self.headers)
        assert r.status_code >= 400, r.text
        return r.status_code, r.json()["detail"]

    async def order(self, **x) -> dict:
        return await self("POST", "/orders", {**self.form, **x}, 201)


@pytest.fixture
async def shop(api, boss) -> Shop:
    ask = Shop(api, boss)
    own = {
        "form": "fop", "name": "Тестовий Тест Тестович", "code": "", "vatCode": "", "address": "", "director": "",
        "tax": "single2", "vat": False, "retail": True, "otherIncome": {"year": 2026, "amount": 0}, "isDefault": True,
        "accounts": [{"id": "a", "iban": IBAN, "isMain": True}],
    }
    ask.company = (await ask("PUT", "/own-companies/new", own))["id"]
    client = {
        "contact": {"name": "Клієнт Перший", "points": [{"kind": "phone", "value": "0671112233"}]},
        "company": {"name": "ТОВ «Платник»", "edo": True},
    }
    ids = await ask("POST", "/clients", client, 201)
    ask.contact, ask.payer = ids["contactId"], ids["companyId"]
    ask.form = {
        "contact_id": ask.contact, "payer_company_id": ask.payer, "payment_method": "bank", "channel": "telegram",
        "delivery": {"type": "pickup"}, "deadline": "2030-01-15T16:00:00Z", "items": [line()],
    }
    return ask


async def test_from_the_form_to_ready(shop):
    o = await shop.order(discount=200)
    assert (o["number"], o["status"], o["total_price"], o["payment_status"]) == ("O-0001", "pending", "1000.00", "pending")
    assert (o["customer_name"], o["contact_name"], o["vchasno"]) == ("ТОВ «Платник»", "Клієнт Перший", True)
    assert o["delivery"] == {"type": "pickup", "city": None, "point": "Основна філія", "ttn": None, "manual": None}
    assert (await shop.order())["number"] == "O-0002"

    assert await shop.no("PUT", "/orders/O-0001/status", {"status": "execution"}) == (409, "Немає оплати (публічна оферта)")
    money = (await shop("POST", "/orders/O-0001/payments", {"key": "k", "method": "bank", "amount": 1000}, 201))["money"]
    assert (money["received"], money["due"], money["payments"][0]["number"]) == (1000, 0, "НР-00001")
    # the same form once more
    assert len((await shop("POST", "/orders/O-0001/payments", {"key": "k", "method": "bank", "amount": 1000}, 201))["money"]["payments"]) == 1

    doc = await shop("GET", f"/orders/{o['id']}")
    assert (doc["status"], doc["auto_started"], doc["payment_status"], doc["view_only"]) == ("execution", True, "paid", False)
    layouts = doc["items"][0]["files"]["layouts"]
    assert [x["name"] for x in layouts] == ["O-0001_1_Перед_logo.pdf", "O-0001_1_Перед_logo (2).pdf"]
    item = doc["items"][0]["id"]
    assert (await shop("PATCH", f"/orders/O-0001/items/{item}", {"ready": True}))["items"][0]["ready"]
    done = await shop("PUT", "/orders/O-0001/status", {"status": "done"})
    assert done["status"] == "done" and done["ready_at"] and not done["auto_started"]
    assert (await shop("GET", "/orders/ready-for-pickup"))["total"] == 1

    h = await shop("GET", "/orders/O-0001/history")
    assert [e["group"] for e in h["events"]] == ["origin", "payment", "status", "status", "production", "status"]
    assert h["events"][-1]["skipped"] == ["printing", "printed", "postprint"]
    assert h["origin"]["type"] == "manager" and h["finish"]["type"] == "running"
    assert len((await shop("GET", "/orders/O-0001/history?types=production"))["events"]) == 2
    finished = await shop("PUT", "/orders/O-0001/status", {"status": "successful"})
    assert finished["done_at"] and (await shop("GET", "/orders/O-0001/history"))["finish"]["type"] == "issue"


async def test_form_is_checked(shop):
    no = lambda **x: shop.no("POST", "/orders", {**shop.form, **x})  # noqa: E731
    assert await no(items=[]) == (422, "Додайте хоча б один виріб")
    assert await no(items=[line(discount=2000)]) == (422, "Знижка більша за ціну виробу")
    for wrong in ({"price": -5}, {"qty": 0}, {"price": "NaN"}):
        assert (await no(items=[line(**wrong)]))[0] == 422
    assert (await no(contact_id="00000000-0000-0000-0000-000000000000"))[0] == 404
    # a failed form takes no number
    assert (await shop.order())["number"] == "O-0001"


async def test_price_comes_from_the_calculator(shop):
    cheap = {**line(), "price": 1, "qty": 5, "materials": [], "config": {**line()["config"], "calc": {"total": 1}}}
    o = await shop.order(items=[cheap])
    it = (await shop("GET", f"/orders/{o['number']}"))["items"][0]
    assert (o["total_price"], it["price"], it["qty"], it["config"]["calc"]) == ("1200.00", 1200, 1000, {"total": 1200})
    assert it["materials"] and it["consumption"] == [{"itemId": 1, "qty": 10}]
    # the same line with another price is only calculated again
    again = await shop("PUT", f"/orders/{o['number']}/items", {"items": [{**it, "price": 2}]})
    assert (again["total_price"], len(again["items"])) == ("1200.00", 1)
    assert (await shop.no("POST", "/orders", {**shop.form, "items": [line(productId="p1")]}))[0] == 422


async def test_nobody_without_a_login(api, shop):
    await shop.order()
    for path in ("/orders", "/orders/O-0001", "/orders/O-0001/money", "/print-forms/documents?refs=O-0001", "/references/organizations"):
        assert (await api.get(path)).status_code in (401, 403)
    assert (await api.post("/orders", json=shop.form)).status_code in (401, 403)
    # the old cart took any price from anybody
    assert (await api.get("/cart")).status_code == 404


async def test_items_and_requisites(shop):
    await shop.order(as_quote=True, discount=100)
    doc = await shop("GET", "/orders/O-0001")
    first = doc["items"][0]
    changed = await shop("PUT", "/orders/O-0001/items", {"items": [{**first, "params": "Ø 60 мм"}, line(name="Листівка", price=300)]})
    assert (changed["total_price"], len(changed["items"]), changed["items"][0]["id"]) == ("1400.00", 2, first["id"])
    assert changed["summary"] == "Наліпка кругла · 1000 шт; Листівка · 1000 шт"

    put = lambda **x: shop("PUT", "/orders/O-0001", x)  # noqa: E731
    assert (await put(is_urgent=True))["is_urgent"]
    d = await put(delivery={"type": "np", "city": "Львів", "point": "відд. №12"}, payment_method="cash", channel="email")
    assert (d["delivery"]["city"], d["payment_method"], d["channel"]) == ("Львів", "cash", "email")
    d = await put(contact_id=shop.contact, payer_company_id=None)
    assert (d["customer_name"], d["contact_name"], d["client"]["payer_company_id"]) == ("Клієнт Перший", "приватна особа", None)
    d = await put(finish_at="2030-02-01T10:30:00+02:00")
    assert d["finish_at"].startswith("2030-02-01T08:30")
    texts = {e["text"]: e for e in (await shop("GET", "/orders/O-0001/history"))["events"]}
    assert texts["Змінено поле «Дедлайн»"]["old"] == "15.01.2030 18:00" and texts["Змінено поле «Дедлайн»"]["new"] == "01.02.2030 10:30"
    assert texts["Змінено поле «Оплата»"]["new"] == "Готівка"

    await shop("PUT", "/orders/O-0001/status", {"status": "pending"})
    assert (await shop.no("PUT", "/orders/O-0001", {"is_urgent": False}))[0] == 409
    await shop("PUT", "/orders/O-0001/status", {"status": "paid"})
    assert (await shop.no("PUT", "/orders/O-0001/items", {"items": [first]}))[0] == 409
    assert (await shop.no("PUT", "/orders/O-0001", {"channel": "site"}))[0] == 409
    # only the deadline may move when the work goes on
    await put(finish_at="2030-02-02T10:30:00+02:00")


async def test_states(shop):
    await shop.order()
    status = lambda **x: shop("PUT", "/orders/O-0001/status", x)  # noqa: E731
    d = await status(status="paid")
    assert d["status"] == "execution"
    money = await shop("GET", "/orders/O-0001/money")
    assert (money["received"], money["payments"][0]["posting"]["reason"]) == (1200, "Стан «Оплачено» вибрано вручну")
    assert await shop.no("PUT", "/orders/O-0001/status", {"status": "pending"}) == (422, "Вкажіть причину й коментар (від 5 символів)")
    d = await status(status="pending", reason="Помилка", comment="не те замовлення")
    assert d["status"] == "pending" and d["comments"][0]["system"]
    assert (await shop.no("PUT", "/orders/O-0001/status", {"status": "canceled"}))[0] == 422
    d = await status(status="canceled", reason="Клієнт передумав")
    assert (d["status"], d["canceled_from"]) == ("canceled", "pending")
    assert await shop.no("PUT", "/orders/O-0001/status", {"status": "paid"}) == (409, "Перехід недоступний")


async def test_payments(shop):
    await shop.order()
    pay = lambda **x: shop.no("POST", "/orders/O-0001/payments", {"method": "bank", "amount": 1200, **x})  # noqa: E731
    assert (await pay(amount=0))[0] == 422
    assert (await pay(amount=1300))[1].startswith("До сплати лишилось 1")
    assert (await pay(amount=500))[1].startswith("Без договору лише повна оплата")
    assert await pay(method="liqpay") == (422, "Вкажіть номер транзакції")
    assert await pay(at="2035-01-01T00:00:00Z") == (422, "Дата оплати ще не настала")
    assert await pay(method="liqpay", externalId="t1") == (409, "LiqPay: модуль вимкнено")
    async for db in app.dependency_overrides[get_db]():
        db.add(MoneyConnections(company_id=uuid.UUID(shop.company), service="liqpay", branch="", name="i1", info={}))
        await db.commit()
    r = await shop("POST", "/orders/O-0001/payments", {"method": "liqpay", "amount": 1200, "externalId": "t1"}, 201)
    assert await pay() == (409, "Замовлення вже оплачено")
    await shop.order()
    twice = await shop.no("POST", "/orders/O-0002/payments", {"method": "liqpay", "amount": 1200, "externalId": "t1"})
    assert twice == (409, "Транзакцію t1 вже проведено: НР-00001, O-0001")
    assert (await shop("GET", f"/clients/companies/{shop.payer}/orders"))[0]["number"] == "O-0002"

    company = await shop("GET", f"/companies/{shop.payer}")
    assert (company["balance"], company["ordersCount"], company["ordersSum"]) == (0, 2, 2400)
    p = r["money"]["payments"][0]["id"]
    assert (await shop.no("POST", f"/payments/{p}/cancel", {"reason": ""}))[0] == 422
    assert (await shop("POST", f"/payments/{p}/cancel", {"reason": "Не те замовлення"}))["canceled"]["reason"] == "Не те замовлення"
    d = await shop("GET", "/orders/O-0001")
    assert (d["status"], d["payment_status"], d["auto_started"]) == ("pending", "pending", False)
    related = await shop("GET", "/orders/O-0001/related")
    assert related["tree"][0]["canceled"] and related["summary"]["received"] == 0

    # what a person has started goes on without the money, and the client owes for it
    await shop("POST", "/orders/O-0001/payments", {"method": "bank", "amount": 1200}, 201)
    await shop("PUT", "/orders/O-0001/status", {"status": "printing"})
    p = (await shop("GET", "/orders/O-0001/money"))["payments"][-1]["id"]
    await shop("POST", f"/payments/{p}/cancel", {"reason": "Помилка"})
    assert (await shop("GET", "/orders/O-0001"))["status"] == "printing"
    assert (await shop("GET", "/companies?balance=debt"))["items"][0]["balance"] == -1200
    assert (await shop("GET", "/contacts?balance=debt"))["total"] == 0


async def test_company_without_a_register_takes_transfers_only(shop):
    state = (await shop("GET", "/own-companies"))["companies"][0]
    await shop("PUT", f"/own-companies/{shop.company}", {**state, "retail": False})
    refusal = (422, "Ця організація приймає лише оплату на рахунок")
    assert await shop.no("POST", "/orders", {**shop.form, "payment_method": "cash"}) == refusal
    await shop.order()
    assert await shop.no("PUT", "/orders/O-0001", {"payment_method": "card"}) == refusal
    assert (await shop("GET", "/orders/O-0001/money"))["ways"] == ["bank"]


async def test_income_of_the_own_company(shop):
    await shop.order()
    await shop("POST", "/orders/O-0001/payments", {"method": "bank", "amount": 1200}, 201)
    assert (await shop("GET", "/own-companies"))["income"][shop.company] >= 1200
    org = (await shop("GET", "/references/organizations"))[0]
    assert (org["name"], org["limit"], org["isDefault"]) == ("ФОП Тестовий Т. Т.", "ok", True)


async def test_documents(shop):
    await shop.order(discount=200, items=[line(), line(name="Друк листівок", params="А6 · друк 4+4", price=300)])
    invoice, waybill = await shop("GET", "/orders/O-0001/documents")
    assert (invoice["number"], bool(invoice["date"]), waybill["date"]) == ("O-0001", True, None)
    pack = await shop("GET", "/print-forms/documents?refs=O-0001")
    doc = pack["docs"][0]
    assert [x["name"] for x in doc["lines"]] == ["Наліпка кругла, Ø 50 мм, 4+0", "Листівок, А6"]
    assert sum(x["sum"] for x in doc["lines"]) == doc["total"] == 1300
    assert pack["sellers"][0]["accounts"] == [IBAN] and pack["sellers"][0]["missing"] == ["РНОКПП", "адреса"]
    form = {"kind": "invoice", "ref": "O-0001", "number": "O-0001", "date": invoice["date"], "companyId": shop.company}
    await shop("POST", "/print-forms/issued", [form], 204)
    await shop("POST", "/print-forms/issued", [form], 204)
    assert (await shop("GET", "/orders/O-0001/documents"))[0]["changed"] is False
    assert len((await shop("GET", "/print-forms/documents?refs=O-0001"))["docs"][0]["issued"]) == 1
    await shop("PUT", "/orders/O-0001/items", {"items": [line(price=900)]})
    assert (await shop("GET", "/orders/O-0001/documents"))[0]["changed"] is True
    assert (await shop.no("GET", "/print-forms/documents?refs=O-9999"))[0] == 404


async def test_journal(shop):
    await shop.order(as_quote=True)
    await shop.order(channel="email", payer_company_id=None)
    page = await shop("GET", "/orders/?tab=all&status=pending&limit=1")
    assert (page["total"], page["all_total"], page["items"][0]["number"], page["next_cursor"]) == (1, 2, "O-0002", None)
    first = await shop("GET", "/orders/?limit=1&sort=created_asc")
    assert (first["items"][0]["number"], first["next_cursor"]) == ("O-0001", "1")
    count = lambda q: shop("GET", f"/orders/count?{q}")  # noqa: E731
    assert await count(f"participants=client:{shop.payer}") == {"count": 1}
    assert await count(f"participants=client:{shop.contact}") == {"count": 2}
    assert await count("channel=email&payment=unpaid") == {"count": 1}
    assert await count("payment=paid") == {"count": 0}
    assert await count("from=2020-01-01&to=2020-02-01") == {"count": 0}
    assert await count("tab=pending") == {"count": 0}
    assert await count("statuses_override=calculation,done") == {"count": 1}
    facets = await shop("GET", "/orders/facets?status=pending")
    assert (facets["status"]["calculation"], facets["status"]["pending"], facets["total"]) == (1, 1, 1)
    assert (await shop("GET", "/orders/?group=new"))["total"] == 0
    assert [p["role"] for p in await shop("GET", "/orders/participants/search?q=Клієнт")] == ["client", "client"]

    ids = {o["number"]: o["id"] for o in (await shop("GET", "/orders"))["items"]}
    allowed = {t["status"]: t["allowed"] for t in await shop("GET", f"/orders/transitions?ids={','.join(ids.values())}")}
    assert allowed["pending"] == [ids["O-0001"]] and allowed["execution"] == [] and len(allowed["canceled"]) == 2
    r = await shop("POST", "/orders/bulk-status", {"ids": list(ids.values()), "status": "paid"})
    assert r == {"changed": ["O-0002"], "skipped": ["O-0001"]}
    assert (await shop("GET", "/orders/O-0002"))["status"] == "execution"
    assert await shop("POST", "/orders/comments", {"order_ids": list(ids.values()), "text": "Терміново"}) == {"added": 2}

    tabs = await shop("GET", "/users/me/order-tabs")
    assert (await count(f"tab={tabs[0]['id']}")) == {"count": 1}
    assert (await shop("PUT", "/users/me/order-tabs", []) ) == [] == await shop("GET", "/users/me/order-tabs")
    columns = {"columns": [{"id": "number", "visible": True, "order": 0}]}
    assert await shop("PUT", "/users/me/table-settings/orders", columns) == columns
    assert len((await shop("DELETE", "/users/me/table-settings/orders"))["columns"]) == 10


async def test_repeat_and_reprint(shop):
    await shop.order(discount=200)
    r = await shop("POST", "/orders/O-0001/repeat", {"with_changes": True}, 201)
    assert (r["number"], r["status"], r["total_price"], r["finish_at"]) == ("O-0002", "calculation", "1000.00", None)
    item = (await shop("GET", "/orders/O-0001"))["items"][0]["id"]
    body = {"items": [{"id": item, "qty": 100}], "reason": "Брак друку", "responsible": "Цех", "comment": "смуги"}
    assert (await shop.no("POST", "/orders/O-0001/reprint", body))[0] == 409
    await shop("PUT", "/orders/O-0001/status", {"status": "paid"})
    await shop("PUT", "/orders/O-0001/status", {"status": "printed"})
    assert (await shop.no("POST", "/orders/O-0001/reprint", {**body, "items": [{"id": item, "qty": 5000}]}))[0] == 422
    p = await shop("POST", "/orders/O-0001/reprint", body, 201)
    assert (p["status"], p["total_price"], p["is_reprint"], p["reprint_of"]["number"]) == ("paid", "0.00", True, "O-0001")
    doc = await shop("GET", f"/orders/{p['number']}")
    assert (doc["items"][0]["qty"], doc["items"][0]["price"], doc["comments"][0]["text"]) == (100, 120, "смуги")
    assert await shop("GET", f"/orders/{p['number']}/documents") == []
    assert [x["type"] for x in (await shop("GET", "/orders/O-0001/related"))["tree"]] == ["payment", "repeat", "reprint"]


async def test_text_for_the_client(shop):
    await shop.order()
    m = await shop("GET", "/orders/O-0001/confirmation")
    assert m["channels"] == [] and "1/1 НАЛІПКА КРУГЛА" in m["text"] and "Оплата за рахунком № O-0001" in m["text"]
    assert re.search(r"Готовність: \d+ робоч\w+ (день|дні|днів)", m["text"]) and "{" not in m["text"]
    await shop("POST", "/orders/O-0001/confirmation/copied", code=204)
    assert (await shop.no("POST", "/orders/O-0001/confirmation", {"channel": "email", "text": "x"}))[0] == 422
    assert await shop("GET", "/orders/O-0001/history") and not any(x["event"] not in ("invoice", "waybill") for x in await shop("GET", "/outbox"))
    assert (await shop("GET", "/orders/O-0001/message?event=readyPickup"))["mode"] == "off"


async def test_discount_limit_of_a_manager(api, boss, shop):
    limits = {"managerItemPct": 10, "managerOrderPct": 15}
    await shop("PUT", "/discount-settings", limits)
    _, his = await staff_of(api, boss, "manager")
    his = Shop(api, his)
    his.form = shop.form
    assert await his.no("POST", "/orders", {**his.form, "items": [line(discount=130)]}) == (422, "Знижка на позицію — до 10 %")
    assert await his.no("POST", "/orders", {**his.form, "discount": 200}) == (422, "Знижка на замовлення — до 15 %")
    await his.order(discount=180)
    # a discount given by the admin stays when a manager saves the items
    big = await shop.order(items=[line(discount=600)])
    doc = await his("GET", f"/orders/{big['number']}")
    await his("PUT", f"/orders/{big['number']}/items", {"items": doc["items"]})
    more = [{**doc["items"][0], "discount": 700}]
    assert (await his.no("PUT", f"/orders/{big['number']}/items", {"items": more}))[0] == 422


async def test_worker_sees_no_money_and_changes_only_the_stage(api, boss, shop):
    await shop.order()
    await shop("PUT", "/orders/O-0001/status", {"status": "paid"})
    _, h = await staff_of(api, boss, "prepress")
    his = Shop(api, h)
    doc = await his("GET", "/orders/O-0001")
    assert (doc["total_price"], doc["items"][0]["price"], "calc" in doc["items"][0]["config"]) == ("0.00", 0, False)
    assert (await his("GET", "/orders"))["items"][0]["total_price"] == "0.00"
    assert "payment" not in {e["group"] for e in (await his("GET", "/orders/O-0001/history"))["events"]}
    assert "1 200" not in (await api.get("/orders/O-0001/related", headers=h)).text
    pack = await his("GET", "/print-forms/documents?refs=O-0001")
    assert (pack["sellers"], pack["docs"][0]["total"], pack["docs"][0]["buyer"]["name"]) == ([], None, "")
    for method, path, body in (
        ("GET", "/orders/O-0001/money", None), ("GET", "/orders/O-0001/documents", None), ("POST", "/orders", shop.form),
        ("PUT", "/orders/O-0001", {"channel": "site"}), ("PUT", "/orders/O-0001/items", {"items": [line(price=1)]}),
        ("POST", "/orders/O-0001/payments", {"method": "cash", "amount": 1}), ("POST", "/orders/O-0001/repeat", {}),
        ("PUT", "/orders/O-0001/status", {"status": "canceled", "reason": "x"}),
    ):
        assert (await his.no(method, path, body))[0] == 403, path
    assert (await his("PUT", "/orders/O-0001/status", {"status": "printed"}))["status"] == "printed"
    assert await his.no("PUT", "/orders/O-0001/status", {"status": "done"}) == (409, "Недоступно для вашої ролі")
    r = await his("POST", "/orders/bulk-status", {"ids": [doc["id"]], "status": "done"})
    assert r["skipped"] == ["O-0001"]


async def test_order_of_another_branch_is_only_to_look_at(api, boss, shop):
    second = await shop("PUT", "/branches/new", branch())
    await shop.order(branch_id=second["id"], production_branch_id=second["id"])
    _, h = await staff_of(api, boss, "prepress")
    his = Shop(api, h)
    assert (await his("GET", "/orders"))["total"] == 0
    assert (await his("GET", "/orders/O-0001"))["view_only"] is True
    assert await his.no("POST", "/orders/O-0001/comments", {"text": "x"}) == (403, "Замовлення іншої філії можна лише переглядати")
    # it is made in the first branch now, so its people work with it
    first = (await shop("GET", "/branches/mine"))["branches"][0]["id"]
    await shop("PUT", "/orders/O-0001", {"production_branch_id": first})
    assert (await his("GET", "/orders"))["total"] == 1
    await his("POST", "/orders/O-0001/comments", {"text": "x"}, 201)


async def test_file_of_a_layout_and_of_a_comment(api, boss, shop):
    await shop.order()
    r = await api.post("/orders/files", files={"file": ("макет.pdf", b"%PDF-1.4", "application/pdf")}, headers=boss)
    f = r.json()
    assert r.status_code == 201 and f["name"] == "макет.pdf"
    c = await shop("POST", "/orders/O-0001/comments", {"text": "", "file": f}, 201)
    assert (await api.get(c["file"]["url"].removeprefix("/api/v1"))).content == b"%PDF-1.4"
    assert (await shop.no("POST", "/orders/O-0001/comments", {"text": " "}))[0] == 422


async def test_merged_clients_keep_their_orders(shop):
    await shop.order()
    other = (await shop("POST", "/clients", {"contact": {"name": "Клієнт Інший"}}, 201))["contactId"]
    await shop("POST", "/contacts/merge", {"keepId": other, "mergeId": shop.contact, "fields": []})
    assert [o["number"] for o in await shop("GET", f"/clients/contacts/{other}/orders")] == ["O-0001"]
    # the name is as it was in the order
    assert (await shop("GET", "/orders/O-0001"))["contact_name"] == "Клієнт Перший"


async def test_talk_about_an_order_and_the_bell(shop, api, boss):
    e, his = await staff_of(api, boss, "manager")
    o = await shop.order()
    n = o["number"]
    him = Shop(api, his)
    assert await him("GET", "/chats/internal?tab=orders") == []
    await shop("POST", f"/orders/{n}/comments", {"text": "@Тест, глянь"}, 201)
    room = (await him("GET", "/chats/internal?tab=mentions"))[0]
    assert room["id"] == f"order:{n}" and room["unread"] == 1 and room["orderNumber"] == n
    assert (await him("GET", f"/chats/internal/order:{n}/messages"))["messages"][0]["text"] == "@Тест, глянь"
    assert (await him("GET", "/notifications"))["items"][0]["order"] == n
    await him("POST", f"/chats/internal/order:{n}/read", code=204)
    assert (await him("GET", "/notifications"))["unread"] == 0
    # my order is moved by somebody else; what I do myself does not ring
    await him("PUT", f"/orders/{n}/status", {"status": "canceled", "reason": "Клієнт відмовився"})
    ring = await shop("GET", "/notifications")
    assert ring["total"] == 1 and ring["items"][0]["type"] == "status" and "Скасовано" in ring["items"][0]["title"]
    assert (await him("GET", "/notifications"))["total"] == 1
