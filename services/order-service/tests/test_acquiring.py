"""Online payment: links, payments found by themselves, receipts after them, refunds. LiqPay and monobank are played by
`Pay`, which follows their documentation; no request leaves the tests."""
import asyncio
import base64
import hashlib
import json
import os
import uuid
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from src.config import settings
from src.models.acquiring import GatewayRefunds, PaymentLinks
from src.models.money import MoneyConnections, PaymentRefunds
from src.services import acquiring
from src.services.access import utcnow
from tests.test_bank import shop_db
from tests.test_cash import by_itself, change, kasa, stored, till  # noqa: F401
from tests.test_orders import calculator, line, shop  # noqa: F401

PUBLIC, PRIVATE, TOKEN = "i1234567890", "liqpay-private-key", "mono-merchant-token"


def sign(data: str, key: str = PRIVATE) -> str:
    return base64.b64encode(hashlib.sha3_256((key + data + key).encode()).digest()).decode()


class Pay:
    def __init__(self, kasa):  # noqa: F811
        self.kasa = kasa
        self.paid: dict[str, dict] = {}
        self.invoices: dict[str, dict] = {}
        self.asked: list[str] = []
        self.back: list[float] = []
        self.fail = None  # "lost" — a refund is carried out, no answer; "no" — refused; "slow" — not finished yet

    def answer(self, r: httpx.Request) -> httpx.Response:
        if r.url.host == "www.liqpay.ua":
            form = parse_qs(r.content.decode())
            data = form["data"][0]
            body = json.loads(base64.b64decode(data))
            self.asked.append(f"liqpay {body['action']}")
            if body["public_key"] != PUBLIC:
                return httpx.Response(200, json={"result": "error", "status": "error", "err_code": "public_key_not_found"})
            assert body["version"] == 7
            if form["signature"][0] != sign(data):
                return httpx.Response(200, json={"result": "error", "err_code": "invalid_signature"})
            return httpx.Response(200, json=self.liqpay(body, r))
        if r.url.host == "api.monobank.ua":
            if r.headers["X-Token"] != TOKEN:
                return httpx.Response(403, json={"errCode": "FORBIDDEN", "errText": "forbidden"})
            what = r.url.path.removeprefix("/api/merchant/")
            self.asked.append(f"monopay {what}")
            return httpx.Response(200, json=self.mono(what, r))
        return self.kasa.answer(r)

    def liqpay(self, b: dict, r) -> dict:
        p = self.paid.get(b["order_id"])
        if not p:
            return {"result": "error", "err_code": "payment_not_found", "err_description": "Платіж не знайдено"}
        if b["action"] == "status":
            return {"result": "ok", **p}
        if self.fail == "no":
            return {"result": "error", "err_code": "limit", "err_description": "Недостатньо коштів"}
        self.back.append(b["amount"])
        p["left"] = p.get("left", p["amount"]) - b["amount"]
        if p["left"] <= 0:
            p["status"] = "reversed"
        if self.fail == "lost":
            raise httpx.ReadTimeout("late", request=r)
        return {"result": "ok", "status": "reversed", "payment_id": p["payment_id"]}

    def mono(self, what: str, r) -> dict:
        if what == "details":
            return {"merchantId": "m1", "merchantName": "x"}
        if what == "invoice/create":
            b = json.loads(r.content)
            i = f"inv{len(self.invoices)}"
            self.invoices[i] = {"invoiceId": i, "status": "created", "amount": b["amount"], "ccy": b["ccy"], "ask": b}
            return {"invoiceId": i, "pageUrl": f"https://pay.mbnk.biz/{i}"}
        if what == "invoice/status":
            return {k: v for k, v in self.invoices[r.url.params["invoiceId"]].items() if k != "ask"}
        assert what == "invoice/cancel"
        b = json.loads(r.content)
        if self.fail == "no":
            return {"status": "failure"}
        state = "processing" if self.fail == "slow" else "success"
        self.back.append(b["amount"] / 100)
        self.invoices[b["invoiceId"]].setdefault("cancelList", []).append({"status": state, "amount": b["amount"], "extRef": b["extRef"]})
        if self.fail == "lost":
            raise httpx.ReadTimeout("late", request=r)
        return {"status": state}

    def pays(self, link: PaymentLinks, amount=None) -> None:
        """The client has paid by the link."""
        amount = float(link.amount if amount is None else amount)
        if link.service == "liqpay":
            self.paid[str(link.id)] = {"status": "success", "payment_id": 555, "amount": amount, "currency": "UAH", "end_date": int(utcnow().timestamp() * 1000),
                                       "rrn_debit": "777", "sender_card_mask2": "414949*17", "sender_card_type": "visa"}
        else:
            self.invoices[link.external_id] |= {"status": "success", "amount": round(amount * 100), "modifiedDate": utcnow().isoformat().replace("+00:00", "Z"),
                                                "paymentInfo": {"maskedPan": "44411144******17", "rrn": "888", "paymentSystem": "visa"}}


@pytest.fixture
async def pay(till, monkeypatch, kasa) -> Pay:  # noqa: F811
    """The shop with a register, LiqPay and Monopay, and an unpaid order of 1480."""
    p, real = Pay(kasa), httpx.AsyncClient
    # the transport of `kasa` is replaced by the one that knows all three
    monkeypatch.setattr(httpx, "AsyncClient", lambda **x: real(**({"transport": x["transport"]} if "transport" in x else {}) or {"transport": httpx.MockTransport(p.answer)}))
    async for db in shop_db():
        db.add(MoneyConnections(company_id=uuid.UUID(till.company), service="privat", branch="", name="1037", info={"iban": "UA1", "id": "UA1"}))
        await db.commit()
    p.url = f"/payment-settings/{till.company}"
    await till("PUT", f"{p.url}/liqpay", {"key": PRIVATE, "name": PUBLIC, "account": "privat"})
    s = await till("PUT", f"{p.url}/monopay", {"key": TOKEN, "account": "privat"})
    assert s["connections"][till.company]["monopay"] | {"keyEnd": ""} == {
        "state": "on", "keyEnd": "", "name": "", "test": False, "account": "privat", "from": None, "error": None}
    return p


async def link_of(till, method, ref="O-0001") -> PaymentLinks:  # noqa: F811
    r = await till("POST", f"/orders/{ref}/pay-link", {"method": method})
    return next(x for x in await stored(PaymentLinks) if x.url == r["url"])


async def money(till, ref="O-0001") -> dict:  # noqa: F811
    return await till("GET", f"/orders/{ref}/money")


async def later() -> None:
    await change(PaymentLinks, next_at=utcnow() - timedelta(seconds=1))
    await by_itself(acquiring.follow_links)


@pytest.mark.parametrize("method", ["liqpay", "monopay"])
async def test_a_link_is_paid(till, pay, method, monkeypatch, kasa):  # noqa: F811
    monkeypatch.setattr(settings, "PUBLIC_API_URL", "https://api.test/")
    x = await link_of(till, method)
    assert (await link_of(till, method)).id == x.id
    if method == "liqpay":
        q = {k: v[0] for k, v in parse_qs(urlsplit(x.url).query).items()}
        ask = json.loads(base64.b64decode(q["data"]))
        assert q["signature"] == sign(q["data"]) and (ask["action"], ask["amount"], ask["currency"], ask["order_id"]) == ("pay", 1480, "UAH", str(x.id))
        text, notify = ask["description"], ask["server_url"]
    else:
        ask = pay.invoices["inv0"]["ask"]
        assert (ask["amount"], ask["ccy"]) == (148000, 980) and 250_000 < ask["validity"] <= 259_200
        text, notify = ask["merchantPaymInfo"]["destination"], ask["webHookUrl"]
    assert text == "Оплата за друковану продукцію, замовлення O-0001" and notify == f"https://api.test/api/v1/payments/notify/{method}"
    await later()
    assert (await money(till))["payments"] == []
    pay.pays(x)
    await later()
    m = await money(till)
    p, r = m["payments"][0], m["receipts"][0]
    assert (p["amount"], p["method"], p["posting"]["author"], p["externalId"], m["due"]) == (1480, method, "Система", "555" if method == "liqpay" else "inv0", 0)
    # the receipt goes by itself, with the card in it
    assert (r["state"], r["posting"]["author"], m["missing"]) == ("done", "Система", 0)
    sent = kasa.asked[-1]["fiscal"]["receipt"]["pays"][0]
    assert (sent["type"], sent["rrn"], sent["paysys"], "cardmask" in sent) == ({"liqpay": 17, "monopay": 16}[method], "777" if method == "liqpay" else "888", "visa", True)
    assert (await till("GET", "/orders/O-0001"))["status"] == "execution"
    n = len(pay.asked)
    await later()
    assert len(pay.asked) == n and len((await money(till))["payments"]) == 1
    assert (await till.no("POST", f"/payments/{p['id']}/cancel", {"reason": "x"}))[1] == "Оплату підтвердив сервіс: оформіть повернення"
    assert (await till.no("POST", "/orders/O-0001/pay-link", {"method": method})) == (409, "Замовлення вже оплачено")


async def test_notifications(till, pay):  # noqa: F811
    a, b = await link_of(till, "liqpay"), await link_of(till, "monopay")
    note = lambda name, **x: till.api.post(f"/payments/notify/{name}", **x)  # noqa: E731
    data = base64.b64encode(json.dumps({"order_id": str(a.id), "status": "success", "amount": 1480}).encode()).decode()
    n = len(pay.asked)
    # a forged one changes nothing, and nobody is even asked
    for body in ({"data": data, "signature": sign(data, "other")}, {"data": "%%%", "signature": "x"}):
        assert (await note("liqpay", data=body)).status_code == 200
    assert (await note("monopay", content=b"[1")).status_code == 200 and (await note("monopay", json={"invoiceId": "nope"})).status_code == 200
    assert len(pay.asked) == n
    # a true signature about money that has not come
    await note("liqpay", data={"data": data, "signature": sign(data)})
    await note("monopay", json={"invoiceId": b.external_id, "status": "success"})
    assert (await money(till))["payments"] == []
    pay.pays(b)
    for _ in range(2):
        await note("monopay", json={"invoiceId": b.external_id})
    assert [p["method"] for p in (await money(till))["payments"]] == ["monopay"]


async def test_a_person_and_the_service(till, pay):  # noqa: F811
    # posted by hand first: the late answer confirms it
    x = await link_of(till, "liqpay")
    hand = {"method": "liqpay", "amount": 1480, "externalId": "777", "receipt": True}
    r = await till("POST", "/orders/O-0001/payments", hand, 201)
    assert not r["found"] and r["receipt"]["state"] == "done"
    pay.pays(x)
    await later()
    m = await money(till)
    assert (len(m["payments"]), m["payments"][0]["externalId"], bool(m["payments"][0]["confirmedAt"]), len(m["receipts"])) == (1, "555", True, 1)
    # the service knows about the payment when a person posts it
    await till.order()
    pay.pays(await link_of(till, "monopay", "O-0002"))
    r = await till("POST", "/orders/O-0002/payments", {**hand, "method": "monopay"}, 201)
    assert (r["found"], len(r["money"]["payments"]), r["receipt"]["state"]) == (True, 1, "done")
    await till.order()
    assert (await till("POST", "/orders/O-0003/payments/check"))["payment"] is None
    pay.pays(await link_of(till, "monopay", "O-0003"))
    assert (await till("POST", "/orders/O-0003/payments/check"))["payment"]["amount"] == 1480


async def test_money_nobody_waited_for(till, pay):  # noqa: F811
    a, b = await link_of(till, "liqpay"), await link_of(till, "monopay")
    pay.pays(a)
    pay.pays(b)
    await later()
    m = await money(till)
    assert (m["received"], m["due"], m["fiscalized"]) == (2960, 0, 2960)
    events = [e["text"].replace("\xa0", " ") for e in (await till("GET", "/orders/O-0001/history"))["events"]]
    assert any("понад борг 1 480,00 ₴" in t for t in events)
    # everything goes back by the two ways it came
    assert await till.give({0: 100, 1: 100, 2: 100}) and sorted(pay.back) == [1480, 1480]
    assert (await money(till))["refunded"] == 2960


@pytest.mark.parametrize("method", ["liqpay", "monopay"])
async def test_a_return(till, pay, method):  # noqa: F811
    pay.pays(await link_of(till, method))
    await later()
    pay.fail = "no"
    assert (await till.give({0: 50})).startswith("Гроші не повернуто. ")
    assert (await money(till))["refunded"] == 0 and not pay.back
    pay.fail = None
    r = await till.give({0: 50}, key="k")
    assert (r[0]["amount"], r[0]["state"], pay.back) == (200, "done", [200])
    assert (await till.give({0: 50}, key="k"))[0]["id"] == r[0]["id"] and pay.back == [200]
    # the answer about the rest is lost
    pay.fail = "lost"
    said = await till.give({0: 50, 1: 100, 2: 100}, key="z")
    assert "не відповів" in said and pay.back == [200, 1280]
    assert await till.give({0: 50, 1: 100, 2: 100}, key="z") == "Повернення вже виконується"
    pay.fail = None
    await change(GatewayRefunds, created_at=utcnow() - timedelta(minutes=2))
    await by_itself(acquiring.finish_refunds)
    m = await money(till)
    assert (m["refunded"], m["fiscalized"], len(await stored(PaymentRefunds)), pay.back) == (1480, 0, 2, [200, 1280])
    assert (await till("GET", "/orders/O-0001"))["payment_status"] == "refunded"


async def test_a_part_is_lost_at_liqpay(till, pay):  # noqa: F811
    """LiqPay does not tell about a part: only a person can, after a look into the cabinet."""
    pay.pays(await link_of(till, "liqpay"))
    await later()
    pay.fail = "lost"
    assert "Перевірте в кабінеті" in await till.give({0: 50})
    pay.fail = None
    await change(GatewayRefunds, created_at=utcnow() - timedelta(minutes=2))
    await by_itself(acquiring.finish_refunds)
    assert "Перевірте в кабінеті" in await till.give({0: 50})
    assert "Спершу завершіть повернення на 200" in await till.give({1: 50})
    await change(GatewayRefunds, created_at=utcnow() - timedelta(minutes=11))
    await by_itself(acquiring.finish_refunds)
    assert (await money(till))["refunded"] == 0
    assert (await till.give({0: 50}))[0]["amount"] == 200 and pay.back == [200]


async def test_a_slow_refund_of_mono(till, pay):  # noqa: F811
    x = await link_of(till, "monopay")
    pay.pays(x)
    await later()
    pay.fail = "slow"
    assert "ще повертає гроші" in await till.give({0: 100, 1: 100, 2: 100})
    pay.invoices[x.external_id]["cancelList"][0]["status"] = "success"
    pay.invoices[x.external_id]["status"] = "reversed"
    await change(GatewayRefunds, created_at=utcnow() - timedelta(minutes=2))
    await by_itself(acquiring.finish_refunds)
    assert (await money(till))["refunded"] == 1480 and pay.back == [1480]


async def test_connections(till, pay):  # noqa: F811
    url = f"{pay.url}/liqpay"
    no = lambda **x: till.no("PUT", url, {"name": PUBLIC, "account": "privat", **x})  # noqa: E731
    assert await no(key="wrong-private") == (422, "LiqPay не приймає ключ")
    assert await no(name="i0") == (422, "LiqPay не приймає ключ")
    assert await no(account="mono") == (422, "Виберіть рахунок для виплат")
    assert await no(name="sandbox_1") == (422, "Це тестовий ключ: увімкніть «Тестовий режим»")
    assert await till.no("PUT", f"{pay.url}/monopay", {"key": "wrong-token", "account": "privat"}) == (422, "Monopay не приймає ключ")
    assert (await till("POST", f"{url}/check", {"name": PUBLIC, "account": "privat"}))["ok"]
    assert (await money(till))["ways"] == ["cash", "card", "liqpay", "monopay", "bank"]
    # a link that a client may still pay by keeps the key
    x = await link_of(till, "liqpay")
    assert (await till.no("DELETE", url))[1].startswith("Клієнти ще мають посилання")
    await till("PUT", "/modules/liqpay", {"enabled": False})
    assert (await money(till))["ways"] == ["cash", "card", "monopay", "bank"]
    assert (await till.no("POST", "/orders/O-0001/pay-link", {"method": "liqpay"}))[1] == "LiqPay: модуль вимкнено"
    # money by the old link is still found
    pay.pays(x)
    await later()
    assert (await money(till))["due"] == 0
    await till("DELETE", url)
    assert (await till.no("DELETE", f"{pay.url}/privat"))[1] == "На рахунок ПриватБанк приходять виплати Monopay"


async def test_an_old_link_is_left(till, pay):  # noqa: F811
    await link_of(till, "liqpay")
    await change(PaymentLinks, expires_at=utcnow() - timedelta(hours=2))
    await later()
    assert (await stored(PaymentLinks))[0].state == "closed"
    n = len(pay.asked)
    await later()
    assert len(pay.asked) == n


async def test_the_link_is_in_the_text_for_the_client(till, pay):  # noqa: F811
    await till.order(payment_method="liqpay")
    text = lambda: till("GET", "/orders/O-0002/confirmation")  # noqa: E731
    assert "{pay}" in (await text())["text"]
    x = await link_of(till, "liqpay", "O-0002")
    assert f"Оплатити онлайн: {x.url}" in (await text())["text"]


@pytest.mark.skipif(not os.getenv("TEST_DB_URL"), reason="locks of the rows need PostgreSQL")
async def test_everything_at_once(till, pay, kasa):  # noqa: F811
    x = await link_of(till, "monopay")
    pay.pays(x)
    note = [till.api.post("/payments/notify/monopay", json={"invoiceId": x.external_id}) for _ in range(4)]
    check = [till.api.post("/orders/O-0001/payments/check", headers=till.headers) for _ in range(3)]
    hand = till.api.post("/orders/O-0001/payments", json={"method": "monopay", "amount": 1480, "externalId": "z"}, headers=till.headers)
    codes = {r.status_code for r in await asyncio.gather(*note, *check, hand, by_itself(acquiring.follow_links)) if r}
    m = await money(till)
    assert codes <= {200, 201, 409} and (m["received"], m["fiscalized"], len(m["receipts"]), kasa.n) == (1480, 1480, 1, 1)
    back = await asyncio.gather(*(till.give({0: 100, 1: 100, 2: 100}, key="r") for _ in range(4)))
    assert pay.back == [1480] and any(isinstance(b, list) for b in back)
    assert (await money(till))["refunded"] == 1480
