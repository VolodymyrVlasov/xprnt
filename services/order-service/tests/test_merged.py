"""«Зведені замовлення»: how orders are collected, one invoice, payments by parts and the bank."""
import smtplib

from tests.conftest import staff_of
from tests.services import BOX, PASS, made_up
from tests.test_bank import both, feed  # noqa: F401
from tests.test_contracts import day, desk, terms  # noqa: F401
from tests.test_orders import calculator, line, shop  # noqa: F401


def price(sum_: float) -> dict:
    return {"items": [line(price=sum_)]}


async def ids(s, *numbers: str) -> list[str]:
    return [(await s("GET", f"/orders/{n}"))["id"] for n in numbers]


def bill(s, **x) -> dict:
    return {"companyId": s.company, "date": day(), "dueDate": day(10), "channels": [], **x}


async def test_by_hand(desk):  # noqa: F811
    for sum_ in (1000, 500, 300):
        await desk.order(**price(sum_))
    one, two, three = await ids(desk, "O-0001", "O-0002", "O-0003")
    assert [x["number"] for x in await desk("GET", f"/super-orders/candidates?payer={desk.payer}")] == ["O-0003", "O-0002", "O-0001"]
    p = (await desk("GET", "/super-orders/payers?q=платник"))[0]
    assert (p["id"], p["unpaidCount"], p["unpaidSum"], p["contract"]) == (desk.payer, 3, 1800, None)
    form = {"payerId": desk.payer, "orderIds": [one, two]}
    assert (await desk.no("POST", "/super-orders", {**form, "orderIds": []}))[0] == 422
    assert (await desk.no("POST", "/super-orders", {**form, "payerId": desk.contact}))[1] == "O-0001: інший платник"
    assert (await desk.no("POST", "/super-orders", {**form, "rule": {"kind": "sum", "amount": 0}}))[0] == 422
    s = await desk("POST", "/super-orders", form, 201)
    url = f"/super-orders/{s['number']}"
    assert (s["number"], s["state"], s["total"], s["due"], s["orderNumbers"], s["rule"]) == (
        "ЗВ-0001", "open", 1500, 1500, ["O-0001", "O-0002"], {"kind": "manual"})
    assert await desk.no("POST", "/super-orders", form) == (409, "O-0001: вже у ЗВ-0001")
    # its money goes through the invoice only
    assert (await desk.no("POST", "/orders/O-0001/payments", {"method": "bank", "amount": 1000}))[0] == 409
    assert (await desk.no("PUT", "/orders/O-0001/status", {"status": "execution"}))[0] == 409
    assert (await desk("GET", "/orders/O-0001"))["merged"]["number"] == "ЗВ-0001"
    row = next(o for o in (await desk("GET", "/orders"))["items"] if o["number"] == "O-0001")
    assert row["super_order_id"] == "ЗВ-0001"

    assert (await desk("POST", f"{url}/orders", {"orderIds": [three]}))["ordersCount"] == 3
    assert (await desk("DELETE", f"{url}/orders/{three}"))["total"] == 1500
    s = await desk("PATCH", url, {"title": "Грудень", "managerName": "Менеджер", "rule": {"kind": "sum", "amount": 1500}})
    assert (s["title"], s["ready"], s["rule"]["amount"]) == ("Грудень", True, 1500)
    assert (await desk.no("POST", f"{url}/payments", {"method": "bank", "amount": 1, "date": day()}))[1] == "Спершу виставте рахунок"

    s = await desk("POST", f"{url}/invoice", bill(desk))
    assert (s["state"], s["invoice"]["number"], s["invoice"]["amount"], s["invoice"]["sentAt"]) == ("invoiced", "РФ-00001", 1500, None)
    assert (await desk.no("POST", f"{url}/orders", {"orderIds": [three]}))[0] == (await desk.no("DELETE", url))[0] == 409
    assert (await desk("DELETE", f"{url}/invoice"))["state"] == "open"
    assert (await desk("POST", f"{url}/invoice", bill(desk)))["invoice"]["number"] == "РФ-00002"

    # 1200: the first order is closed and starts, the second is paid in part
    pay = {"key": "k1", "method": "bank", "amount": 1200, "date": day()}
    s = await desk("POST", f"{url}/payments", pay)
    assert (s["state"], s["received"], s["due"], s["payments"][0]["number"]) == ("partial", 1200, 300, "НР-00001")
    assert (await desk("POST", f"{url}/payments", pay))["received"] == 1200
    assert [(o["number"], o["paid"], o["paidAmount"]) for o in s["orders"]] == [("O-0002", False, 200), ("O-0001", True, 1000)]
    assert (await desk("GET", "/orders/O-0001"))["status"] == "execution"
    assert (await desk("GET", "/orders/O-0002"))["status"] == "pending"
    assert (await desk.no("POST", f"{url}/payments", {**pay, "key": "k2", "amount": 301}))[0] == 422
    part = (await desk("GET", "/orders/O-0001/money"))["payments"][0]
    assert part["number"] == "НР-00001/1" and (await desk.no("POST", f"/payments/{part['id']}/cancel", {"reason": "x"}))[0] == 409
    assert (await desk.no("DELETE", f"{url}/invoice"))[1] == "Є надходження: рахунок не скасувати"

    p = s["payments"][0]["id"]
    assert (await desk.no("POST", f"{url}/payments/{p}/cancel", {"reason": ""}))[0] == 422
    s = await desk("POST", f"{url}/payments/{p}/cancel", {"reason": "Помилка"})
    assert (s["state"], s["due"], s["payments"]) == ("invoiced", 1500, [])
    assert (await desk("GET", "/orders/O-0001"))["payment_status"] == "pending"
    s = await desk("POST", f"{url}/payments", {"method": "bank", "amount": 1500, "date": day()})
    assert s["state"] == "paid" and (await desk("GET", "/orders/O-0002"))["status"] == "execution"
    texts = [e["text"] for e in await desk("GET", f"{url}/history")]
    assert texts[-1] == "Зведене створено" and any(t.startswith("Скасовано НР-00001") for t in texts)

    # an order of its own in a document of its own disappears with it
    s = await desk("POST", "/super-orders", {"payerId": desk.payer, "orderIds": [three]}, 201)
    await desk("DELETE", f"/super-orders/{s['number']}/orders/{three}", code=204)
    assert (await desk.no("GET", f"/super-orders/{s['number']}"))[0] == 404
    f = await desk("GET", "/super-orders/facets")
    assert f["states"] == {"open": 0, "invoiced": 0, "partial": 0, "paid": 1}
    assert (await desk("GET", "/super-orders?tab=due"))["total"] == 0 and (await desk("GET", "/super-orders/count"))["count"] == 1


async def test_orders_of_a_contract_are_collected(desk):  # noqa: F811
    await desk.signed(terms("period", limit=5000))
    o = await desk.order(**price(1000))
    assert o["super_order_id"] == "ЗВ-0001"
    await desk.order(**price(700))
    s = await desk("GET", "/super-orders/ЗВ-0001")
    assert (s["ordersCount"], s["contract"], s["rule"], s["payDays"]) == (2, f"№ 01/{day()[:4]}", {"kind": "period", "every": "month"}, 10)
    # work goes on without the money
    assert (await desk("PUT", "/orders/O-0001/status", {"status": "execution"}))["payment_status"] == "pending"
    c = (await desk("GET", "/contracts"))["items"][0]
    assert (c["debt"], [(x["number"], x["due"]) for x in (await desk("GET", f"/contracts/{c['id']}"))["settlements"]]) == (1700, [("ЗВ-0001", 1700)])
    # a canceled order is not in the invoice; the change after the invoice asks for a new sum
    await desk("POST", "/super-orders/ЗВ-0001/invoice", bill(desk))
    await desk("PUT", "/orders/O-0002/status", {"status": "canceled", "reason": "Клієнт передумав"})
    s = await desk("GET", "/super-orders/ЗВ-0001")
    assert (s["total"], s["changedTo"], s["orders"][0]["excluded"]) == (1000, 1000, True)
    assert (await desk("PUT", "/super-orders/ЗВ-0001/invoice"))["changedTo"] is None
    # an issued document takes no more orders
    assert (await desk.order(**price(100)))["super_order_id"] == "ЗВ-0002"
    # an order with another payer leaves the open one
    await desk("PUT", "/orders/O-0003", {"contact_id": desk.contact, "payer_company_id": None})
    assert (await desk("GET", "/orders/O-0003"))["merged"] is None
    assert (await desk.no("GET", "/super-orders/ЗВ-0002"))[0] == 404


async def test_papers(desk, monkeypatch):  # noqa: F811
    out = made_up(monkeypatch)
    await desk.order(**price(1000))
    await desk.order(**price(500))
    form = {"payerId": desk.payer, "orderIds": await ids(desk, "O-0001", "O-0002")}
    s = await desk("POST", "/super-orders", form, 201)
    assert s["channels"] == []
    url = f"/super-orders/{s['number']}"
    assert (await desk.no("POST", f"{url}/invoice", bill(desk, channels=["edo"])))[0] == 409
    # the invoice is issued even when the letter did not go
    s = await desk("POST", f"{url}/invoice", bill(desk, channels=["email"]))
    assert s["invoice"]["number"] == "РФ-00001" and "Пошту не підключено" in s["invoice"]["problem"]
    await desk("POST", "/chats/channels/email/connect", {"account": BOX, "key": PASS})
    out.box.fail = smtplib.SMTPRecipientsRefused({})
    assert (await desk.no("POST", f"{url}/invoice/send"))[0] == 409
    out.box.fail = None
    s = await desk("POST", f"{url}/invoice/send")
    assert (s["invoice"]["problem"], s["invoice"]["channels"], bool(s["invoice"]["sentAt"])) == (None, ["email"], True)
    assert next(out.box.sent[-1].iter_attachments()).get_content().startswith(b"%PDF")

    pack = await desk("GET", f"/print-forms/documents?merged={s['number']}")
    d = pack["docs"][0]
    assert (d["total"], [x["order"] for x in d["lines"]], d["invoice"]["number"]) == (1500, ["O-0001", "O-0002"], "РФ-00001")
    form = {"kind": "waybill", "ref": s["number"], "number": s["number"], "date": day(), "companyId": desk.company}
    await desk("POST", "/print-forms/issued", [form], 204)
    d = (await desk("GET", f"/print-forms/documents?merged={s['number']}"))["docs"][0]
    assert "waybill" in str(d)
    # an order inside has no invoice of its own
    assert "invoice" not in [x["kind"] for x in await desk("GET", "/orders/O-0001/documents") if x.get("number") == "O-0001"]


async def test_bank_finds_the_invoice(feed, both):  # noqa: F811
    s = feed
    await s.order(items=[line(price=800)])
    await s("POST", "/super-orders", {"payerId": s.payer, "orderIds": await ids(s, "O-0001", "O-0002")}, 201)
    await s("POST", "/super-orders/ЗВ-0001/invoice", bill(s))
    # the number of the invoice, a part of the money
    both.income(1500, "Оплата згідно рахунку РФ-00001")
    assert await s.sync() == (1, 1, 0)
    d = await s("GET", "/super-orders/ЗВ-0001")
    assert (d["state"], d["received"], d["payments"][0]["fromBank"]) == ("partial", 1500, True)
    a = (await s.rows())[0]["allocations"][0]
    assert (a["number"], a["amount"]) == ("ЗВ-0001", 1500)
    assert (await s.no("POST", f"/super-orders/ЗВ-0001/payments/{d['payments'][0]['id']}/cancel", {"reason": "x"}))[0] == 409
    # the number of an order inside: the rest of the document
    both.income(500, "за замовлення O-0002", at=None)
    assert await s.sync() == (1, 1, 0)
    assert (await s("GET", "/super-orders/ЗВ-0001"))["state"] == "paid"
    assert (await s("GET", "/orders/O-0002"))["payment_status"] == "paid"
    # the allocation is taken back in the bank
    row = next(r for r in await s.rows() if r["amount"] == 500)
    row = await s("POST", f"/bank/operations/{row['id']}/unallocate", {"reason": "Не той рахунок"})
    assert row["allocations"] == [] and (await s("GET", "/super-orders/ЗВ-0001"))["due"] == 500
    # and given to the document by hand
    target = next(t for t in await s("GET", f"/bank/targets?operationId={row['id']}") if t["number"] == "ЗВ-0001")
    assert (target["target"], target["due"]) == ("merged", 500)
    await s("POST", f"/bank/operations/{row['id']}/allocate", {"items": [{"id": "ЗВ-0001", "amount": 500}]})
    assert (await s("GET", "/super-orders/ЗВ-0001"))["state"] == "paid"


async def test_bank_confirms_what_was_typed(feed, both):  # noqa: F811
    await feed("POST", "/super-orders", {"payerId": feed.payer, "orderIds": await ids(feed, "O-0001")}, 201)
    await feed("POST", "/super-orders/ЗВ-0001/invoice", bill(feed))
    await feed("POST", "/super-orders/ЗВ-0001/payments", {"method": "bank", "amount": 400, "date": day()})
    both.income(400, "РФ-00001")
    assert await feed.sync() == (1, 1, 0)
    s = await feed("GET", "/super-orders/ЗВ-0001")
    assert (s["received"], len(s["payments"]), s["payments"][0]["fromBank"]) == (400, 1, True)
    p = (await feed("GET", "/orders/O-0001/money"))["payments"]
    assert len(p) == 1 and p[0]["operationId"] and p[0]["confirmedAt"]


async def test_rights(desk):  # noqa: F811
    _, worker = await staff_of(desk.api, desk.headers, "prepress")
    assert (await desk.api.get("/super-orders", headers=worker)).status_code == 403
