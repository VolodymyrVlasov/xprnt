"""ТТН of Nova Poshta. Its answers are invented here in the shape of real ones: the directories, the price and the tracking
were compared with the live API on 30.12.2026, the requests with a key never were."""
import io
import json

import httpx
import pytest
from pypdf import PdfReader, PdfWriter
from sqlalchemy import select

from src.dependencies import get_db
from src.main import app
from src.models.module import ModuleKeys
from src.models.shipment import Shipments
from src.services import novaposhta, shipments
from tests.conftest import staff_of
from tests.test_orders import calculator, shop  # noqa: F401

KEY = "0123456789abcdef0123456789abcdef"
KYIV = {"Present": "м. Київ, Київська обл.", "MainDescription": "Київ", "SettlementTypeCode": "м.", "Ref": "s-kyiv", "DeliveryCity": "c-kyiv"}
VILLAGE = {"Present": "с. Київ, Вознесенський р-н, Миколаївська обл.", "MainDescription": "Київ", "SettlementTypeCode": "с.", "Ref": "s-v", "DeliveryCity": "c-v"}
LVIV = {"Present": "м. Львів, Львівська обл.", "MainDescription": "Львів", "SettlementTypeCode": "м.", "Ref": "s-lviv", "DeliveryCity": "c-lviv"}


def place(n: str, city: str, category: str = "Branch", kg: str = "30", cost: str = "0", size=(120, 70, 70), **x) -> dict:
    sizes = dict(zip(("Length", "Width", "Height"), size))
    word = 'Поштомат "Нова Пошта"' if category == "Postomat" else "Відділення"
    return {
        "Description": f"{word} №{n} (до {kg} кг): вул. Тестова, {n}", "ShortAddress": f"Тест, вул. Тестова, {n}", "Ref": f"w-{n}",
        "Number": n, "CityRef": city, "CategoryOfWarehouse": category, "TotalMaxWeightAllowed": kg, "PlaceMaxWeightAllowed": "0",
        "MaxDeclaredCost": cost, "SendingLimitationsOnDimensions": sizes, "ReceivingLimitationsOnDimensions": sizes,
        "WarehouseStatus": "Working", "DenyToSelect": "0", "OnlyReceivingParcel": "0", **x,
    }


LOCKER = {"category": "Postomat", "kg": "20", "cost": "29000", "size": (60, 40, 30)}
PLACES = {
    "s-kyiv": [place("1", "c-kyiv"), place("7", "c-kyiv", DenyToSelect="1"), place("500", "c-kyiv", **LOCKER)],
    "s-lviv": [place("12", "c-lviv"), place("5001", "c-lviv", **LOCKER), place("3", "c-lviv", kg="10")],
}


def pdf(pages: int) -> bytes:
    w, f = PdfWriter(), io.BytesIO()
    for _ in range(pages):
        w.add_blank_page(283, 283)
    w.write(f)
    return f.getvalue()


class NovaPoshta:
    def __init__(self):
        self.asked: list[tuple[str, dict, str]] = []
        self.refuse: dict[str, list[str]] = {}
        self.silent: set[str] = set()
        self.codes: dict[str, tuple[int, str]] = {}
        self.made = 0

    def last(self, method: str) -> dict:
        return next(p for m, p, _ in reversed(self.asked) if m == method)

    def data(self, method: str, p: dict) -> list:
        match method:
            case "searchSettlements":
                return [{"Addresses": [a for a in (KYIV, VILLAGE, LVIV) if a["MainDescription"].lower().startswith(p["CityName"].lower())]}]
            case "getWarehouses":
                found = PLACES.get(p["SettlementRef"], [])
                return [
                    w for w in found
                    if w["Number"] == p.get("WarehouseId", w["Number"]) and p.get("FindByString", "") in w["Description"]
                    and ("TypeOfWarehouseRef" not in p or w["CategoryOfWarehouse"] == "Postomat")
                ]
            case "getStreet":
                return [{"StreetsType": "вул.", "Description": d, "Ref": f"st-{d}"} for d in ("Садова", "Садова 1-а ") if p["FindByString"].strip() in d]
            case "getDocumentPrice":
                return [{"Cost": 90, "AssessedCost": 500}]
            case "getDocumentDeliveryDate":
                return [{"DeliveryDate": {"date": "2026-12-31 15:00:00.000000", "timezone_type": 3, "timezone": "Europe/Kyiv"}}]
            case "getCounterparties":
                return [{"Ref": "sender"}]
            case "getCounterpartyContactPersons":
                return [{"Ref": "contact", "Description": "Тестовий Тест Тестович", "Phones": "380670000001"}]
            case "getStatusDocuments":
                return [
                    {"Number": d["DocumentNumber"], "StatusCode": str(c), "Status": t, "ScheduledDeliveryDate": ""}
                    for d in p["Documents"] for c, t in [self.codes.get(d["DocumentNumber"], (3, "Номер не знайдено"))]
                ]
            case "delete":
                return [{"Ref": p["DocumentRefs"]}]
        if "CounterpartyType" in p:
            return [{"Ref": "person", "ContactPerson": {"success": True, "data": [{"Ref": "person-contact"}]}}]
        if "StreetRef" in p:
            return [{"Ref": "address"}]
        self.made += method == "save"
        ref = p.get("Ref") or f"doc-{self.made}"
        return [{"Ref": ref, "IntDocNumber": f"2045000000000{ref[-1]}", "CostOnSite": 75, "EstimatedDeliveryDate": "31.12.2026"}]

    def answer(self, r: httpx.Request) -> httpx.Response:
        if r.url.host == "my.novaposhta.ua":
            assert f"/apiKey/{KEY}/" in r.url.path
            return httpx.Response(200, content=pdf(r.url.path.count("orders[]")))
        b = json.loads(r.content)
        method, p = b["calledMethod"], b["methodProperties"]
        self.asked.append((method, p, b["apiKey"]))
        if method in self.silent and "CounterpartyType" not in p:
            raise httpx.ReadTimeout("no answer")
        errors = self.refuse.get(method) or (["API key expired"] if b["apiKey"] not in ("", KEY) else [])
        body = {"success": not errors, "data": [] if errors else self.data(method, p), "errors": errors, "translatedErrors": []}
        return httpx.Response(200, json=body)


@pytest.fixture
def post(monkeypatch) -> NovaPoshta:
    fake = NovaPoshta()
    novaposhta._kept.clear()
    monkeypatch.setattr(novaposhta, "client", lambda timeout=20: httpx.AsyncClient(transport=httpx.MockTransport(fake.answer)))
    yield fake
    novaposhta._kept.clear()


LINK = {"key": KEY, "contact": "Тестовий Тест", "phone": "067 000 00 01", "city": "Київ", "point": "Відділення №1", "locker": "Поштомат №500"}
NP = {"type": "np", "city": "Львів", "point": "відд. №12"}


@pytest.fixture
async def connected(shop, post):  # noqa: F811
    await shop("PUT", f"/delivery-settings/{shop.company}", LINK)
    return shop


async def paid(shop, **delivery) -> str:  # noqa: F811
    o = await shop.order(delivery={**NP, **delivery})
    await shop("POST", f"/orders/{o['number']}/payments", {"method": "bank", "amount": 1200}, 201)
    return o["number"]


async def ship(shop, number: str, **x) -> dict:  # noqa: F811
    draft = (await shop("GET", f"/orders/{number}/shipment"))["draft"]
    return await shop("POST", f"/orders/{number}/shipment", {**draft, **x})


async def track() -> None:
    async for db in app.dependency_overrides[get_db]():
        await shipments.refresh(db)
        break


async def test_connection(api, shop, post):  # noqa: F811
    path = f"/delivery-settings/{shop.company}"
    s = await shop("GET", "/delivery-settings")
    assert (s["connections"], s["defaults"]["senderId"], s["defaults"]["payer"]) == ({}, shop.company, "recipient")
    assert (await shop("POST", f"{path}/check", {**LINK, "key": ""}))["text"] == "Введіть ключ API"
    assert (await shop("POST", f"{path}/check", {**LINK, "key": KEY[:-1] + "0"}))["text"] == "Нова Пошта не приймає ключ"
    assert (await shop.no("PUT", path, {**LINK, "phone": "0679999999", "contact": "Інша Людина"}))[0] == 422
    assert (await shop.no("PUT", path, {**LINK, "point": "Відділення №7"}))[1] == "«Відділення №7» не приймає посилок"
    assert (await shop.no("PUT", path, {**LINK, "key": "../../other"}))[0] == 422
    assert "np" not in await shop("GET", "/modules/active")

    saved = (await shop("PUT", path, LINK))["connections"][shop.company]
    assert saved == {
        "keyEnd": "cdef", "contact": "Тестовий Тест", "phone": "+380670000001", "city": "Київ",
        "point": "Відділення №1 · вул. Тестова, 1", "locker": "Поштомат №500 · вул. Тестова, 500",
    }
    async for db in app.dependency_overrides[get_db]():
        row = (await db.execute(select(ModuleKeys))).scalar_one()
        assert (row.module_id, row.scope) == ("np", shop.company) and KEY not in row.secret
        break
    assert "np" in await shop("GET", "/modules/active")
    # the key stays when only the point changes
    assert (await shop("PUT", path, {**LINK, "key": "", "locker": ""}))["connections"][shop.company]["locker"] == ""
    await shop("PUT", "/delivery-settings", {**s["defaults"], "description": "Наліпки", "weight": 2})
    assert (await shop.no("PUT", "/delivery-settings", {**s["defaults"], "weight": 0}))[0] == 422
    assert (await shop("POST", "/modules/np/check"))["ok"]
    _, his = await staff_of(api, shop.headers, "manager")
    assert (await api.get("/delivery-settings", headers=his)).status_code == 403
    assert (await shop("DELETE", path))["connections"] == {}
    assert "np" not in await shop("GET", "/modules/active")


async def test_directories(shop, post):  # noqa: F811
    names = lambda rows: [r["name"] for r in rows]  # noqa: E731
    assert names(await shop("GET", "/references/np-cities?q=Ки")) == ["Київ", "с. Київ, Вознесенський р-н, Миколаївська обл."]
    assert names(await shop("GET", "/references/np-cities", None)) == []
    assert names(await shop("GET", "/references/np-cities?text=Олена Коваль, Львів, НП 12")) == ["Львів, Львівська обл."]
    # a closed branch is not offered; a bare name is the town
    assert names(await shop("GET", "/references/np-warehouses?city=Київ&kind=branch")) == ["Відділення №1 · вул. Тестова, 1"]
    assert names(await shop("GET", "/references/np-warehouses?city=Львів&kind=locker&q=5001")) == ["Поштомат №5001 · вул. Тестова, 5001"]
    assert names(await shop("GET", "/references/np-streets?city=Львів&q=Садова")) == ["вул. Садова", "вул. Садова 1-а"]
    before = len(post.asked)
    await shop("GET", "/references/np-streets?city=Львів&q=Садова")
    assert len(post.asked) == before


async def test_from_an_order(connected, post):
    shop = connected  # noqa: F811
    n = await paid(shop)
    v = await shop("GET", f"/orders/{n}/shipment")
    d = v["draft"]
    assert (v["blocked"], v["unpaid"], v["shipment"], v["senderName"]) == (None, False, None, "ФОП Тестовий Т. Т.")
    assert (d["recipient"], d["phone"], d["city"], d["point"]) == ("Клієнт Перший", "+380671112233", "Львів, Львівська обл.", "Відділення №12 · вул. Тестова, 12")
    assert (d["declared"], d["senderPoint"], len(v["senderPoints"])) == (1200, "Відділення №1 · вул. Тестова, 1", 2)
    q = {k: d[k] for k in ("kind", "city", "seats", "declared", "date")}
    assert await shop("POST", "/shipments/quote", q) == {"cost": 90, "eta": "2026-12-31"}

    s = (await shop("POST", f"/orders/{n}/shipment", d))["shipment"]
    assert (s["ttn"], s["state"], s["cost"], s["eta"]) == ("20450000000001", "created", 75, "2026-12-31")
    sent = post.last("save")
    assert {k: sent[k] for k in ("ServiceType", "PayerType", "PaymentMethod", "Cost", "Weight", "SeatsAmount", "Recipient", "ContactRecipient",
                                 "RecipientAddress", "CityRecipient", "SenderAddress", "CitySender", "Sender", "ContactSender", "SendersPhone")} == {
        "ServiceType": "WarehouseWarehouse", "PayerType": "Recipient", "PaymentMethod": "Cash", "Cost": "1200", "Weight": "1", "SeatsAmount": "1",
        "Recipient": "person", "ContactRecipient": "person-contact", "RecipientAddress": "w-12", "CityRecipient": "c-lviv", "SenderAddress": "w-1",
        "CitySender": "c-kyiv", "Sender": "sender", "ContactSender": "contact", "SendersPhone": "380670000001",
    }
    # no cash on delivery, ever
    assert not {"AfterpaymentOnGoodsCost", "BackwardDeliveryData"} & set(sent)
    doc = await shop("GET", f"/orders/{n}")
    assert doc["delivery"] == {"type": "np", "ttn": s["ttn"], "city": "Львів, Львівська обл.", "point": "відд. №12", "manual": None}
    assert [x["type"] for x in (await shop("GET", f"/orders/{n}/related"))["tree"]] == ["payment", "ttn"]
    assert await shop.no("POST", f"/orders/{n}/shipment", d) == (409, f"ТТН {s['ttn']} вже створено")

    # another point: the same number
    s = (await shop("PUT", f"/orders/{n}/shipment", {**d, "kind": "locker", "point": "Поштомат №5001", "payer": "sender"}))["shipment"]
    changed = post.last("update")
    assert (s["ttn"], changed["Ref"], changed["ServiceType"], changed["PayerType"]) == ("20450000000001", "doc-1", "WarehousePostomat", "Sender")
    assert (await shop("GET", f"/orders/{n}"))["delivery"]["point"] == "поштомат №5001"
    assert (await shop("DELETE", f"/orders/{n}/shipment"))["shipment"] is None
    assert post.last("delete") == {"DocumentRefs": "doc-1"}
    assert (await shop("GET", f"/orders/{n}"))["delivery"]["ttn"] is None
    texts = [e["text"] for e in (await shop("GET", f"/orders/{n}/history?types=delivery"))["events"] if e["group"] == "delivery"]
    assert texts == ["Створено ТТН 20450000000001", "Змінено ТТН 20450000000001", "Видалено ТТН 20450000000001"]


async def test_to_an_address(connected, post):
    n = await paid(connected)
    to = {"kind": "address", "point": "", "street": "вул. Садова", "house": "5", "flat": "7"}
    assert (await connected.no("POST", f"/orders/{n}/shipment", {**(await connected("GET", f"/orders/{n}/shipment"))["draft"], **to, "street": "Інша"}))[0] == 422
    s = (await ship(connected, n, **to))["shipment"]
    assert (s["street"], s["house"], post.last("save")["RecipientAddress"], post.last("save")["ServiceType"]) == ("вул. Садова", "5", "address", "WarehouseDoors")
    assert next(p for m, p, _ in post.asked if "StreetRef" in p) == {"CounterpartyRef": "person", "StreetRef": "st-Садова", "BuildingNumber": "5", "Flat": "7"}


async def test_refusals(connected, post):
    shop = connected  # noqa: F811
    n = await paid(shop)
    d = (await shop("GET", f"/orders/{n}/shipment"))["draft"]
    path = f"/orders/{n}/shipment"
    seat = d["seats"][0]
    locker = {"kind": "locker", "point": "Поштомат №5001"}
    for wrong in (
        {"recipient": "Клієнт"}, {"phone": "123"}, {"point": "Відділення №99"}, {"point": ""}, {"seats": []}, {"seats": [{**seat, "weight": 0}]},
        {"date": "2020-01-01"}, {**locker, "seats": [{**seat, "weight": 21}]}, {**locker, "seats": [{**seat, "length": 61}]},
        {**locker, "declared": 29001}, {"point": "Відділення №3", "seats": [{**seat, "weight": 11}]}, {"senderPoint": "Поштомат №500", "seats": [{**seat, "height": 45, "width": 45}]},
    ):
        assert (await shop.no("POST", path, {**d, **wrong}))[0] == 422, wrong
    # it may be turned
    post.refuse["save"] = ["Phone is invalid"]
    assert await shop.no("POST", path, {**d, **locker, "seats": [{**seat, "length": 30, "height": 60}]}) == (422, "Нова Пошта: Phone is invalid")
    post.refuse.clear()
    post.silent.add("save")
    status, text = await shop.no("POST", path, d)
    assert status == 502 and "чи не створено ТТН" in text
    post.silent.clear()
    assert (await shop("GET", f"/orders/{n}"))["delivery"]["ttn"] is None

    pickup = (await shop.order())["number"]
    assert (await shop("GET", f"/orders/{pickup}/shipment"))["blocked"] == "Доставка замовлення не Новою Поштою"
    unpaid = (await shop.order(delivery=NP))["number"]
    v = await shop("GET", f"/orders/{unpaid}/shipment")
    assert v["unpaid"] and not v["blocked"]
    quote = (await shop.order(delivery=NP, as_quote=True))["number"]
    assert (await shop("GET", f"/orders/{quote}/shipment"))["blocked"] == "Спершу оформіть замовлення"
    assert (await shop("GET", "/modules/np/impact"))["waiting"] == {"count": 2, "text": "замовлення чекають ТТН"}


async def test_a_ttn_keeps_the_delivery(connected, post):
    shop = connected  # noqa: F811
    n = (await shop.order(delivery=NP))["number"]
    await ship(shop, n)
    assert (await shop.no("PUT", f"/orders/{n}", {"delivery": {"type": "pickup"}}))[0] == 409
    copy = await shop("POST", f"/orders/{n}/repeat", {"with_changes": False}, 201)
    assert copy["delivery"]["ttn"] is None


async def test_number_by_hand(shop, post):  # noqa: F811
    n = await paid(shop)
    path = f"/orders/{n}/shipment"
    assert "не підключено" in (await shop("GET", path))["blocked"]
    assert (await shop.no("PUT", f"{path}/number", {"ttn": "123"}))[0] == 422
    await shop("PUT", f"{path}/number", {"ttn": "20450000000077"})
    assert (await shop("GET", f"/orders/{n}"))["delivery"]["manual"] is True
    other = await paid(shop)
    assert (await shop.no("PUT", f"/orders/{other}/shipment/number", {"ttn": "20450000000077"}))[0] == 409
    await shop("PUT", f"/delivery-settings/{shop.company}", LINK)
    assert (await shop.no("PUT", f"/orders/{other}/shipment/number", {"ttn": "20450000000078"}))[0] == 409
    draft = (await shop("GET", path))["draft"]
    assert (await shop.no("PUT", path, draft)) == (409, "Цю ТТН створено в кабінеті Нової Пошти")
    await shop("DELETE", path)
    assert (await shop("GET", f"/orders/{n}"))["delivery"]["ttn"] is None and post.made == 0


async def test_parcel_moves_the_order(connected, post):
    shop = connected  # noqa: F811
    n = await paid(shop)
    ttn = (await ship(shop, n))["shipment"]["ttn"]
    await track()  # a new number is not known at once
    v = await shop("GET", f"/orders/{n}/shipment")
    assert (v["shipment"]["state"], v["shipment"]["track"], v["scope"]) == ("created", None, "all")
    post.codes[ttn] = (5, "Прямує до міста Львів")
    await track()
    v = await shop("GET", f"/orders/{n}/shipment")
    assert (v["shipment"]["state"], v["shipment"]["track"]["text"], v["scope"]) == ("transit", "Прямує до міста Львів", "none")
    assert (await shop.no("PUT", f"/orders/{n}/shipment", v["draft"]))[0] == 409
    assert (await shop.no("DELETE", f"/orders/{n}/shipment"))[0] == 409
    # still in work for the program: nobody jumps over the workshop, the state follows once it is ready
    assert (await shop("GET", f"/orders/{n}"))["status"] == "execution"
    await shop("PUT", f"/orders/{n}/status", {"status": "done"})
    await track()
    assert (await shop("GET", f"/orders/{n}"))["status"] == "shipped"
    post.codes[ttn] = (9, "Відправлення отримано")
    await track()
    o = await shop("GET", f"/orders/{n}")
    assert o["status"] == "successful" and o["done_at"]
    events = (await shop("GET", f"/orders/{n}/history"))["events"]
    assert (events[-1]["author"], events[-1]["text"], events[-1]["to"]) == ("Нова Пошта", "Отримано клієнтом · НП", "successful")
    # a finished one is not asked about any more
    before = len(post.asked)
    await track()
    assert len(post.asked) == before


async def test_refused_and_deleted_outside(connected, post):
    shop = connected  # noqa: F811
    a, b = await paid(shop), await paid(shop)
    first, second = [(await ship(shop, n))["shipment"]["ttn"] for n in (a, b)]
    for status in ("done", "successful"):
        await shop("PUT", f"/orders/{a}/status", {"status": status})
    post.codes |= {first: (103, "Відмова отримувача"), second: (2, "Видалено")}
    await track()
    doc = await shop("GET", f"/orders/{a}")
    assert doc["status"] == "successful" and "відмовився" in doc["comments"][-1]["text"]
    assert (await shop("GET", f"/orders/{b}"))["delivery"]["ttn"] is None
    async for db in app.dependency_overrides[get_db]():
        assert len((await db.execute(select(Shipments))).scalars().all()) == 1
        break
    await shop("PUT", "/modules/np", {"enabled": False})
    before = len(post.asked)
    await track()
    assert len(post.asked) == before
    assert await shop.no("GET", f"/shipments/marking?orders={a}") == (409, "Нову Пошту вимкнено")


async def test_marking(api, connected, post):
    shop = connected  # noqa: F811
    a, b, c = await paid(shop), await paid(shop), await paid(shop)
    for n in (a, b):
        await ship(shop, n)
    r = await api.get(f"/shipments/marking?orders={a},{b},{c}&copies=2", headers=shop.headers)
    assert r.headers["content-type"] == "application/pdf" and len(PdfReader(io.BytesIO(r.content)).pages) == 4
    assert await shop.no("GET", f"/shipments/marking?orders={c}") == (404, "У вибраних замовлень немає ТТН")


async def test_a_worker_has_no_access(api, connected, post):
    n = await paid(connected)
    _, his = await staff_of(api, connected.headers, "prepress")
    for method, path in (("GET", f"/orders/{n}/shipment"), ("DELETE", f"/orders/{n}/shipment"), ("GET", f"/shipments/marking?orders={n}")):
        assert (await api.request(method, path, headers=his)).status_code == 403
    assert (await api.get(f"/orders/{n}/shipment")).status_code in (401, 403)
