"""«Договори» and the public offer: from a draft to its end, and what a contract lets an order do."""
import smtplib
from datetime import timedelta

import pytest

from src.services.staff import today
from tests.conftest import staff_of
from tests.services import BOX, PASS, made_up
from tests.test_orders import calculator, line, shop  # noqa: F401

NOW = today()
PAY = {"kind": "deferral", "days": 10, "every": "month", "amount": 20000, "advance": 50}


def day(n: int = 0) -> str:
    return (NOW + timedelta(days=n)).isoformat()


def terms(kind: str = "deferral", limit: float = 5000, until: str = "", **pay) -> dict:
    return {"pay": {**PAY, "kind": kind, **pay}, "limit": limit, "until": until or day(365)}


@pytest.fixture
async def desk(shop):  # noqa: F811
    """The shop whose texts have no open places and whose parties have their requisites."""
    own = next(c for c in (await shop("GET", "/own-companies"))["companies"] if c["id"] == shop.company)
    await shop("PUT", f"/own-companies/{shop.company}", {**own, "code": "3000000008", "address": "м. Київ, Тестова, 1"})
    for t in ("sale", "addendum"):
        text = (await shop("GET", f"/contract-templates/{t}"))["sections"]
        for s in text:
            s["clauses"] = [c.replace("[", "").replace("]", "") for c in s["clauses"]]
        await shop("PUT", f"/contract-templates/{t}", {"sections": text})
    main = (await shop("GET", "/branches"))[0]
    await shop("PUT", f"/branches/{main['id']}", {**main, "city": "Київ", "address": "вул. Тестова, 1"})
    settings = await shop("GET", "/contract-settings")
    assert settings["offerSellers"] == [shop.company]
    saved = await shop("PUT", "/contract-settings", {**settings, "site": "https://shop.test/", "email": "hi@shop.test"})
    assert saved["site"] == "shop.test"
    shop.requisites = {"code": "3000000014", "address": "м. Київ, Платна, 2", "email": "buyer@client.test"}
    await shop("PUT", f"/companies/{shop.payer}", {"name": "ТОВ «Платник»", "edo": True, **shop.requisites})
    assert (await shop("GET", f"/companies/{shop.payer}"))["contract"] is None

    async def draft(t: dict, buyer: str = shop.payer) -> dict:
        return await shop("POST", "/contracts", {"buyerId": buyer, "sellerId": shop.company, "templateId": "sale", "terms": t, "prolong": True}, 201)

    async def signed(t: dict, buyer: str = shop.payer) -> dict:
        c = await draft(t, buyer)
        await shop("POST", f"/contracts/{c['id']}/send", {"channel": "paper"})
        return await shop("POST", f"/contracts/{c['id']}/sign", {"date": day()})

    shop.draft, shop.signed = draft, signed
    return shop


async def test_from_a_draft_to_the_end(desk):
    c = await desk.draft(terms())
    assert (c["number"], c["state"], c["buyerKind"], c["signer"], c["buyerEmail"]) == (
        f"01/{NOW.year}", "draft", "companies", "Клієнт Перший", "buyer@client.test")
    assert c["problems"] == [] and "ТОВ «Платник»" in str(c["sheet"])
    url = f"/contracts/{c['id']}"
    again = {"buyerId": desk.payer, "sellerId": desk.company, "templateId": "sale", "terms": terms(), "prolong": True}
    assert await desk.no("POST", "/contracts", again) == (409, f"У покупця вже є договір № 01/{NOW.year}")
    c = await desk("PATCH", url, {"number": f"№ 7/{NOW.year}", "terms": terms("period")})
    assert (c["number"], c["terms"]["pay"]["kind"]) == (f"7/{NOW.year}", "period")
    assert (await desk.no("POST", f"{url}/sign", {"date": day()}))[0] == 409
    assert (await desk.no("POST", f"{url}/send", {"channel": "edo"}))[1].startswith("Надсилання через Вчасно.ЕДО")
    # words of a service are refused, a text of its own is kept
    text = (await desk("GET", f"{url}/text"))["sections"]
    wrong = [{**text[0], "clauses": ["Виконавець надає послуги друку."]}, *text[1:]]
    assert (await desk.no("PATCH", url, {"sections": wrong}))[0] == 422
    mine = [{**text[0], "clauses": [*text[0]["clauses"], "Свій пункт."]}, *text[1:]]
    assert (await desk("POST", f"{url}/text/preview", {"sections": mine}))["sections"] == mine
    assert (await desk("PATCH", url, {"sections": mine}))["ownText"]

    sent = await desk("POST", f"{url}/send", {"channel": "paper"})
    assert (sent["state"], sent["sent"]["channel"]) == ("sent", "paper") and "Свій пункт." in str(sent["sheet"])
    assert (await desk.no("PATCH", url, {"prolong": False}))[0] == (await desk.no("DELETE", url))[0] == 409
    assert (await desk("POST", f"{url}/recall", {}))["state"] == "draft"
    await desk("POST", f"{url}/send", {"channel": "paper"})
    assert (await desk.no("POST", f"{url}/sign", {"date": day(1)}))[1] == "Дата підписання ще не настала"
    done = await desk("POST", f"{url}/sign", {"date": day()})
    assert (done["state"], done["signedAt"]) == ("signed", day())
    card = (await desk("GET", f"/companies/{desk.payer}"))["contract"]
    assert (card["number"], card["limit"], card["billing"]) == (f"№ 7/{NOW.year}", 5000, {"kind": "period", "every": "month"})

    # the terms change with an addendum, from its day
    assert (await desk.no("POST", f"{url}/addenda", {"from": day(), "terms": terms("period")}))[1] == "Умови не змінилися"
    a = (await desk("POST", f"{url}/addenda", {"from": day(), "terms": terms(limit=900)}, 201))["addenda"][0]
    ref = {"addendumId": a["id"]}
    await desk("POST", f"{url}/send", {"channel": "paper", **ref})
    assert (await desk("GET", url))["terms"]["limit"] == 5000
    c = await desk("POST", f"{url}/sign", {"date": day(), **ref})
    assert (c["terms"]["limit"], c["ownTerms"]["limit"], c["addenda"][0]["state"]) == (900, 5000, "signed")
    a = (await desk("POST", f"{url}/addenda", {"from": day(3), "terms": terms(limit=800)}, 201))["addenda"][1]
    assert len((await desk("DELETE", f"{url}/addenda/{a['id']}"))["addenda"]) == 1

    c = await desk("POST", f"{url}/end", {"date": day(), "reason": "agreed"})
    assert c["end"] == {"date": day(), "reason": "agreed"}
    texts = [e["text"] for e in await desk("GET", f"{url}/history")]
    assert texts[-1] == "Договір створено" and len(texts) == 13
    rows = await desk("GET", "/contracts?q=платник")
    assert rows["total"] == 1 and (await desk("GET", "/contracts/count?states=draft"))["count"] == 0


async def test_what_a_draft_lacks(shop):  # noqa: F811
    body = {"buyerId": shop.payer, "sellerId": shop.company, "templateId": "sale", "terms": terms(), "prolong": True}
    assert (await shop.no("POST", "/contracts", {**body, "buyerId": ""}))[1] == "Виберіть покупця"
    assert (await shop.no("POST", "/contracts", {**body, "terms": terms(until=day(-1))}))[0] == 422
    c = await shop("POST", "/contracts", body, 201)
    kinds = [p["kind"] for p in c["problems"]]
    assert kinds[:3] == ["seller", "buyer", "office"] and "місто й адреса філії" in c["problems"][2]["text"] and "place" in str(kinds)
    assert (await shop.no("POST", f"/contracts/{c['id']}/send", {"channel": "paper"}))[0] == 409
    await shop("DELETE", f"/contracts/{c['id']}", code=204)
    buyer = (await shop("GET", f"/contracts/buyers?id={shop.payer}"))[0]
    assert (buyer["contract"], buyer["sellerId"]) == (None, shop.company)


async def test_letters(desk, monkeypatch):
    out = made_up(monkeypatch)
    c = await desk.draft(terms())
    url = f"/contracts/{c['id']}/send"
    mail = {"channel": "email", "email": "buyer@client.test"}
    assert (await desk.no("POST", url, mail))[1].startswith("Пошту не підключено")
    await desk("POST", "/chats/channels/email/connect", {"account": BOX, "key": PASS})
    out.box.fail = smtplib.SMTPRecipientsRefused({})
    assert (await desk.no("POST", url, mail))[0] == 409
    assert (await desk("GET", f"/contracts/{c['id']}"))["state"] == "draft"
    out.box.fail = None
    assert (await desk("POST", url, mail))["sent"]["email"] == "buyer@client.test"
    letter = out.box.sent[-1]
    file = next(letter.iter_attachments())
    assert letter["To"] == "buyer@client.test" and file.get_content_type() == "application/pdf" and file.get_content().startswith(b"%PDF")
    # a second click sends nothing
    assert (await desk.no("POST", url, mail))[0] == 409 and len(out.box.sent) == 1


async def test_work_without_prepayment(desk):
    await desk.order(items=[line(price=3000)])
    status = lambda n, s: desk.no("PUT", f"/orders/O-000{n}/status", {"status": s})  # noqa: E731
    assert await status(1, "execution") == (409, "Немає оплати (публічна оферта)")
    assert (await desk("GET", "/orders/O-0001"))["start_block"]["text"] == "Немає оплати (публічна оферта)"
    c = await desk.signed(terms(limit=5000))
    d = await desk("GET", "/orders/O-0001")
    assert (d["on_contract"], d["start_block"]) == (True, None)
    d = await desk("PUT", "/orders/O-0001/status", {"status": "execution"})
    assert (d["status"], d["payment_status"]) == ("execution", "pending")
    # a part of the price is taken under a contract
    money = (await desk("POST", "/orders/O-0001/payments", {"method": "bank", "amount": 1000}, 201))["money"]
    assert (money["received"], money["due"]) == (1000, 2000)

    # above the limit only the admin lets it go
    await desk.order(items=[line(price=4000)])
    assert (await desk("GET", f"/contracts/{c['id']}"))["over"]
    _, manager = await staff_of(desk.api, desk.headers, "manager")
    admin, desk.headers = desk.headers, manager
    code, text = await status(2, "execution")
    assert code == 409 and "ліміт" in text.lower()
    assert (await desk("GET", "/orders/O-0002"))["start_block"]["adminMay"]
    desk.headers = admin
    assert (await desk("PUT", "/orders/O-0002/status", {"status": "execution"}))["status"] == "execution"
    assert {x["number"]: x["due"] for x in (await desk("GET", f"/contracts/{c['id']}"))["settlements"]} == {"O-0001": 2000, "O-0002": 4000}


async def test_parts_and_prepayment(desk):
    await desk.signed(terms("parts", advance=50))
    await desk.order()
    code, text = await desk.no("PUT", "/orders/O-0001/status", {"status": "execution"})
    assert code == 409 and text.startswith("Наперед потрібно 600") and text.endswith("(50 %)")
    await desk("POST", "/orders/O-0001/payments", {"method": "bank", "amount": 600}, 201)
    assert (await desk("GET", "/orders/O-0001"))["start_block"] is None
    assert (await desk("PUT", "/orders/O-0001/status", {"status": "execution"}))["status"] == "execution"

    person = (await desk("POST", "/clients", {"contact": {"name": "Приватна Особа", "points": [{"kind": "phone", "value": "0509998877"}]}}, 201))["contactId"]
    c = await desk.signed(terms("prepay"), person)
    assert (c["buyerKind"], c["buyerName"]) == ("contacts", "Приватна Особа")
    o = await desk.order(contact_id=person, payer_company_id=None)
    assert (await desk.no("PUT", f"/orders/{o['number']}/status", {"status": "execution"}))[1] == "Немає оплати (за договором передоплата 100 %)"
    assert (await desk.no("POST", f"/orders/{o['number']}/payments", {"method": "bank", "amount": 5}))[0] == 422


async def test_clients_with_two_contracts_are_not_merged(desk):
    other = (await desk("POST", "/clients", {"contact": {"name": "Другий", "points": []}}, 201))["contactId"]
    second = await desk.draft(terms(), other)
    first = await desk.signed(terms(), desk.contact)
    body = {"keepId": desk.contact, "mergeId": other}
    code, text = await desk.no("POST", "/contacts/merge", body)
    assert code == 409 and first["number"] in text and second["number"] in text
    await desk("DELETE", f"/contracts/{second['id']}", code=204)
    await desk("POST", "/contacts/merge", body)
    # the contract goes with the record that goes away
    third = (await desk("POST", "/clients", {"contact": {"name": "Третій", "points": []}}, 201))["contactId"]
    await desk("POST", "/contacts/merge", {"keepId": third, "mergeId": desk.contact})
    assert (await desk("GET", f"/contracts/{first['id']}"))["buyerId"] == third


async def test_templates_and_offer(desk):
    assert (await desk.no("POST", "/contract-templates", {"name": "договір купівлі-продажу"}))[0] == 409
    copy = await desk("POST", "/contract-templates", {"name": "Для мереж"}, 201)
    assert [t["name"] for t in await desk("GET", "/contract-templates")] == ["Договір купівлі-продажу", "Додаткова угода", "Для мереж"]
    assert (await desk.no("PUT", f"/contract-templates/{copy['id']}", {"sections": []}))[1] == "Текст порожній"

    assert await desk("GET", "/offer") is None
    assert (await desk("GET", "/offer/versions"))[0]["state"] == "draft"
    d = await desk("GET", "/offer/draft")
    assert d["problems"] and d["before"] is None
    form = {"from": day(), "reviewedBy": "Юрист", "reviewed": True}
    assert (await desk.no("POST", "/offer/publish", form))[0] == 409
    text = [{**s, "clauses": [c.replace("[", "").replace("]", "") for c in s["clauses"]]} for s in d["sections"]]
    assert (await desk("PUT", "/offer/draft", {"sections": text}))["problems"] == []
    assert (await desk.no("POST", "/offer/publish", {**form, "reviewed": False}))[0] == 422
    await desk.order()
    pack = await desk("GET", "/print-forms/documents?refs=O-0001")
    assert not pack["sellers"][0]["offer"]
    v = await desk("POST", "/offer/publish", form)
    assert (v["version"], v["from"]) == (1, day()) and (await desk("GET", "/offer"))["version"] == 1
    assert (await desk("GET", "/print-forms/documents?refs=O-0001"))["sellers"][0]["offer"]
    assert (await desk.no("POST", "/offer/publish", form))[1].startswith("Версія 1 діє з")
    row = (await desk("GET", "/offer/versions"))[0]
    assert (row["state"], row["orders"]) == ("valid", 1)
    await desk("POST", "/orders/O-0001/payments", {"method": "bank", "amount": 1200}, 201)
    seen = await desk("GET", f"/contacts/{desk.contact}/offer-acceptances")
    assert [(x["version"], x["way"], x["orderNumber"]) for x in seen] == [(1, "bank", "O-0001")]


async def test_reconciliation_and_file(desk):
    await desk.signed(terms())
    await desk.order()
    await desk("POST", "/orders/O-0001/payments", {"method": "bank", "amount": 200}, 201)
    act = f"/print-forms/reconciliation?clientId={desk.payer}&from={day(-1)}&to={day()}"
    assert [(x["debit"], x["credit"]) for x in (await desk("GET", act))["rows"]] == [(0, 200)]
    # goods are sold when the client has them
    for to in ("execution", "done", "successful"):
        await desk("PUT", "/orders/O-0001/status", {"status": to})
    r = await desk("GET", act)
    assert sum(x["debit"] - x["credit"] for x in r["rows"]) == 1000 and r["buyer"]["contract"] .startswith(f"01/{NOW.year} від")
    f = await desk.api.post("/contract-files", files={"file": ("scan.pdf", b"%PDF-1", "application/pdf")}, headers=desk.headers)
    assert f.status_code == 201, f.text
    c = (await desk("GET", "/contracts"))["items"][0]
    assert (await desk("POST", f"/contracts/{c['id']}/files", {"id": f.json()["id"]}))["files"][0]["name"] == "scan.pdf"
    url = (await desk("GET", f"/contract-files/{f.json()['id']}"))["url"]
    assert (await desk.api.get(url.removeprefix("/api/v1"))).content == b"%PDF-1"
    bad = await desk.api.post("/contract-files", files={"file": ("x.zip", b"PK", "application/zip")}, headers=desk.headers)
    assert bad.status_code == 422


async def test_rights(desk):
    _, worker = await staff_of(desk.api, desk.headers, "prepress")
    _, manager = await staff_of(desk.api, desk.headers, "manager")
    c = await desk.draft(terms())
    for path in ("/contracts", f"/contracts/{c['id']}", "/offer", "/super-orders"):
        assert (await desk.api.get(path)).status_code == 403
        assert (await desk.api.get(path, headers=worker)).status_code == 403
        assert (await desk.api.get(path, headers=manager)).status_code == 200
    for path in ("/contract-templates/sale", "/offer/draft"):
        assert (await desk.api.get(path, headers=manager)).status_code == 403
