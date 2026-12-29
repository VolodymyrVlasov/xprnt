"""«Клієнти»: cards, search, duplicates, links, merging, history. Numbers and codes are made up."""
import pytest

from src.services.clients import clean_telegram, company_key, contact_key, near
from tests.test_system import staff_of

PHONE = "+380500000001"
CODE = "00000000"


def tel(*phones: str) -> list[dict]:
    return [{"kind": "phone", "value": p} for p in phones]


def contact(name: str = "Анна Тестова", **x) -> dict:
    return {"name": name, "points": [], "addresses": [], **x}


def company(name: str = "ТОВ «Проба»", **x) -> dict:
    return {"name": name, "fullName": "", "code": None, "address": "", "vat": True, "tax": None, "edo": False, **x}


@pytest.fixture
async def ask(api, boss):
    async def call(method: str, path: str, body=None, status: int = 200):
        r = await api.request(method, path, json=body, headers=boss)
        assert r.status_code == status, r.text
        return r.json()

    return call


async def add(ask, **body) -> tuple[str, str]:
    ids = await ask("POST", "/clients", body, 201)
    return ids["contactId"], ids["companyId"]


def names(view: dict) -> list[tuple[str, bool]]:
    return [(x.get("company", x.get("contact"))["name"], x["isMain"]) for x in view.get("companies", view.get("members"))]


def test_keys():
    assert contact_key("Анна Тестова") == contact_key("тестова  АННА") and contact_key("Анна") == ""
    assert company_key("ТОВ «Проба»") == company_key("Проба")
    assert near("+380500000001", "+380500000099") and not near("+380500000001", "+380500000222")
    assert clean_telegram("https://t.me/proba") == clean_telegram("proba") == "@proba"
    assert clean_telegram("050 000 00 01") == PHONE


async def test_card(ask):
    points = [*tel("050 000-00-01", PHONE), {"kind": "email", "value": "Anna@Test.Example"}, {"kind": "telegram", "value": "@"}]
    addresses = [{"id": "a", "label": "Нова Пошта · Київ, 1", "type": "np", "isDefault": False}]
    c, co = await add(ask, contact=contact(points=points, addresses=addresses), company=company(code=CODE, phone="0800000000"))
    card = await ask("GET", f"/contacts/{c}")
    assert card["points"] == [{"kind": "phone", "value": PHONE}, {"kind": "email", "value": "anna@test.example"}]
    assert card["addresses"][0]["isDefault"] is True and card["managerName"] and names(card) == [("ТОВ «Проба»", True)]
    assert names(await ask("GET", f"/companies/{co}")) == [("Анна Тестова", True)]

    # only what is sent is written
    await ask("PUT", f"/contacts/{c}", {"name": "Анна Інша"})
    after = await ask("PUT", f"/contacts/{c}", {"name": "Анна Інша"})
    assert after["points"] == card["points"] and after["name"] == "Анна Інша"
    events = await ask("GET", f"/clients/contacts/{c}/history")
    assert [e["text"] for e in events] == ["Змінено дані", "Привʼязано до компанії «ТОВ «Проба»»", "Контакт створено"]
    assert events[0]["sub"] == "ПІБ: Анна Тестова → Анна Інша"
    assert await ask("GET", f"/clients/contacts/{c}/orders") == []


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({}, "Вкажіть контакт або компанію"),
        ({"company": company()}, "Додайте контакт компанії"),
        ({"contact": contact(points=tel("123"))}, "Перевірте номер телефону: 123"),
        ({"contact": contact(points=[{"kind": "email", "value": "a@b"}])}, "Перевірте e-mail: a@b"),
        ({"contact": contact(), "company": company(code="00000001")}, "Перевірте ЄДРПОУ / ІПН"),
        ({"contact": contact(), "company": company(iban="UA1")}, "Перевірте IBAN"),
    ],
)
async def test_wrong_client(ask, body, message):
    assert (await ask("POST", "/clients", body, 422))["detail"] == message
    # nothing is left from a half of the pair
    assert (await ask("GET", "/contacts"))["total"] == 0


async def test_search(ask):
    c, co = await add(ask, contact=contact("Анна Коваль", points=tel(PHONE)), company=company("ТОВ «Кава`рня»", code=CODE))
    await add(ask, contact=contact("Богдан 100%"))
    found = lambda q, kind="contacts": ask("GET", f"/{kind}?q={q}")  # noqa: E731
    for q in ("КОВАЛЬ анна", "050 000", "(050) 000-00-01", "кава'рня", "00000000"):
        assert [x["id"] for x in (await found(q))["items"]] == [c], q
    assert [x["id"] for x in (await found("коваль", "companies"))["items"]] == [co]
    assert (await found("100%25"))["total"] == 1 and (await found("1%25"))["total"] == 0
    hits = await ask("GET", "/clients/search?q=кава")
    assert hits["contacts"][0]["companies"] == ["ТОВ «Кава`рня»"] and hits["companies"][0]["contactsCount"] == 1
    assert len((await ask("GET", "/clients/search"))["contacts"]) == 2


async def test_journal(ask):
    for i in range(3):
        await add(ask, contact=contact(f"Контакт {'абв'[i]}"))
    c, co = await add(ask, contact=contact(points=[*tel(PHONE), {"kind": "viber", "value": PHONE}]), company=company())
    first = await ask("GET", "/contacts?limit=3")
    rest = await ask("GET", f"/contacts?limit=3&cursor={first['nextCursor']}")
    assert (first["total"], len(first["items"]), len(rest["items"]), rest["nextCursor"]) == (4, 3, 1, None)
    row = first["items"][0]
    assert (row["mainCompany"], row["companiesExtra"], row["messengers"], row["phone"]) == ("ТОВ «Проба»", 0, ["viber"], PHONE)
    assert (await ask("GET", "/clients/count?tab=contacts&companies=personal"))["count"] == 3
    assert (await ask("GET", "/clients/count?tab=companies"))["count"] == 1
    assert (await ask("GET", "/clients/count?tab=contacts&balance=debt"))["count"] == 0

    tabs = await ask("GET", "/users/me/client-tabs")
    assert (await ask("GET", f"/clients/count?tab={tabs[0]['id']}"))["count"] == 0
    mine = {"id": "t1", "name": "З компаніями", "kind": "contacts", "filter": {"companies": "with"}, "order": 9}
    assert [t["order"] for t in await ask("PUT", "/users/me/client-tabs", [mine])] == [0]
    assert (await ask("GET", "/contacts?tab=t1"))["total"] == 1
    await ask("GET", "/companies?tab=t1", status=422)
    await ask("GET", "/contacts?tab=nope", status=404)
    await ask("PUT", "/users/me/client-tabs", [{**mine, "id": "contacts"}], 422)


async def test_duplicates(ask):
    a, _ = await add(ask, contact=contact(points=tel(PHONE)))
    find = lambda **q: ask("GET", "/contacts/duplicates?" + "&".join(f"{k}={v}" for k, v in q.items()))  # noqa: E731
    assert [(x["id"], x["exact"]) for x in await find(phone="0500000001")] == [(a, True)]
    assert [x["exact"] for x in await find(phone="0500000012")] == [False]
    assert [x["exact"] for x in await find(name="Тестова Анна")] == [False]
    assert await find(phone="050", name="Анна") == [] and await find(phone="0500000001", exclude=a) == []

    same = contact("Борис Інший", points=tel(PHONE))
    assert "Анна Тестова" in (await ask("POST", "/clients", {"contact": same}, 409))["detail"]
    b, _ = await add(ask, contact={**same, "ignoreDuplicates": True})
    # asked once: the next change of the card is not stopped
    assert (await ask("PUT", f"/contacts/{b}", {**same, "name": "Борис Третій"}))["duplicateOf"] is None

    c, _ = await add(ask, contact=contact("Віра Близька", points=tel("+380500000021")))
    assert (await ask("GET", f"/contacts/{c}"))["duplicateOf"] == a
    # the mark goes away when the other one gets another number
    await ask("PUT", f"/contacts/{a}", {"points": tel("+380671234567")})
    assert (await ask("GET", f"/contacts/{c}"))["duplicateOf"] is None


async def test_company_duplicates(ask):
    c, co = await add(ask, contact=contact(), company=company(code=CODE))
    assert [x["exact"] for x in await ask("GET", f"/companies/duplicates?code={CODE}")] == [True]
    body = {"company": company("ФОП Інший", code=CODE), "linkContactId": c}
    await ask("POST", "/clients", body, 409)
    _, second = await add(ask, company=company("ПП «Проба»"), linkContactId=c)
    assert (await ask("GET", f"/companies/{second}"))["duplicateOf"] == co


async def test_links(ask):
    c, first = await add(ask, contact=contact(), company=company("ТОВ «Перша»"))
    _, second = await add(ask, company=company("ТОВ «Друга»"), linkContactId=c)
    other, _ = await add(ask, contact=contact("Богдан Бухгалтер"), linkCompanyId=first, role="бухгалтер")
    member = lambda contact_id, company_id, status=200, **x: ask("PUT", "/members", {"contactId": contact_id, "companyId": company_id, **x}, status)  # noqa: E731
    assert names(await ask("GET", f"/contacts/{c}")) == [("ТОВ «Перша»", True), ("ТОВ «Друга»", False)]
    # the main company of a contact and the main contact of a company are two different marks
    await member(c, second, isMain=True)
    await member(other, first, isMainContact=True)
    assert names(await ask("GET", f"/contacts/{c}")) == [("ТОВ «Друга»", True), ("ТОВ «Перша»", False)]
    assert names(await ask("GET", f"/companies/{first}")) == [("Богдан Бухгалтер", True), ("Анна Тестова", False)]

    await member(other, first, until="2027-01-04")
    assert names(await ask("GET", f"/companies/{first}")) == [("Анна Тестова", True)]
    await member(other, first, 409, until="2027-01-04")
    await member(c, first, 409, until="2027-01-04")  # the only one left
    again = await member(other, first)
    assert (again["until"], again["role"]) == (None, "бухгалтер")
    texts = [e["text"] for e in await ask("GET", f"/clients/companies/{first}/history")]
    assert texts[:3] == ["Привʼязано контакт «Богдан Бухгалтер»", "Відвʼязано контакт «Богдан Бухгалтер»", "Основний контакт: «Богдан Бухгалтер»"]


async def test_merge_contacts(ask):
    place = lambda i: {"id": i, "label": f"Адреса {i}", "type": "taxi", "isDefault": True}  # noqa: E731
    keep, shared = await add(ask, contact=contact(points=tel(PHONE), addresses=[place("1")]), company=company("ТОВ «Спільна»"))
    drop, _ = await add(ask, contact=contact("Аня Т.", points=tel("+380500000003"), addresses=[place("1"), place("2")]), linkCompanyId=shared)
    _, own = await add(ask, company=company("ФОП «Своя»"), linkContactId=drop)
    await ask("PUT", "/members", {"contactId": drop, "companyId": shared, "isMainContact": True})
    third, _ = await add(ask, contact=contact("Хтось Третій", points=tel("+380500000003"), ignoreDuplicates=True))

    await ask("POST", "/contacts/merge", {"keepId": keep, "mergeId": keep}, 422)
    await ask("POST", "/contacts/merge", {"keepId": keep, "mergeId": drop, "fields": ["iban"]}, 422)
    out = await ask("POST", "/contacts/merge", {"keepId": keep, "mergeId": drop, "fields": ["phone"]})
    assert (out["id"], out["name"], out["duplicateOf"]) == (keep, "Анна Тестова", None)
    assert [p["value"] for p in out["points"]] == ["+380500000003", PHONE]
    assert [(a["label"], a["isDefault"]) for a in out["addresses"]] == [("Адреса 1", True), ("Адреса 2", False)]
    assert names(out) == [("ТОВ «Спільна»", True), ("ФОП «Своя»", False)]
    assert names(await ask("GET", f"/companies/{shared}")) == [("Анна Тестова", True)]

    assert (await ask("GET", "/contacts"))["total"] == 2
    assert (await ask("GET", f"/contacts/{drop}"))["id"] == keep  # an old link opens the one that is kept
    await ask("PUT", f"/contacts/{drop}", {"name": "Х"}, 409)
    await ask("POST", "/contacts/merge", {"keepId": third, "mergeId": drop}, 409)
    events = await ask("GET", f"/clients/contacts/{keep}/history")
    assert events[0]["text"] == "Обʼєднано з «Аня Т.»" and "взято з «Аня Т.»: телефон" in events[0]["sub"]
    assert events[1] == {**events[1], "text": "Обʼєднано в «Анна Тестова»", "sub": "запис «Аня Т.»"}

    # a chain of merges keeps the whole history
    await ask("POST", "/contacts/merge", {"keepId": third, "mergeId": keep})
    assert (await ask("GET", f"/contacts/{drop}"))["id"] == third
    texts = [e["text"] for e in await ask("GET", f"/clients/contacts/{third}/history")]
    assert texts.count("Контакт створено") == 3


async def test_merge_companies(ask):
    a, keep = await add(ask, contact=contact(), company=company(code=CODE, vat=None))
    b, drop = await add(ask, contact=contact("Богдан Другий"), company=company("Проба", address="Тестова, 1", vat=False, email="a@test.example"))
    out = await ask("POST", "/companies/merge", {"keepId": keep, "mergeId": drop, "fields": ["email"]})
    assert (out["name"], out["code"], out["email"], out["address"], out["vat"]) == ("ТОВ «Проба»", CODE, "a@test.example", "Тестова, 1", False)
    assert names(out) == [("Анна Тестова", True), ("Богдан Другий", False)]
    assert names(await ask("GET", f"/contacts/{b}")) == [("ТОВ «Проба»", True)]


async def test_rights(api, boss):
    for role, status in (("manager", 200), ("prepress", 403)):
        _, his = await staff_of(api, boss, role)
        for path in ("/contacts", "/companies", "/clients/search", "/clients/count", "/users/me/client-tabs"):
            assert (await api.get(path, headers=his)).status_code == status
    assert (await api.get("/contacts")).status_code == 403
