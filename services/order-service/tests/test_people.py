"""One card with several roles: a client, an employee, a supplier. Names, phones and codes are made up."""
import pytest
from sqlalchemy import select, update

from src import seeds
from src.models.client import ClientCompanies, Contacts
from src.models.office import DictionaryRows
from src.models.staff import Employees
from src.services import order_states, people
from tests.conftest import person, staff_of
from tests.test_catalog import call, paper  # noqa: F401
from tests.test_clients import add, ask, company, contact, tel  # noqa: F401
from tests.test_orders import calculator, line, shop  # noqa: F401
from tests.test_production import clock, pay, tick, works  # noqa: F401
from tests.test_stock import receipt, store  # noqa: F401

PHONE, OTHER = "+380500000001", "+380500000002"


def by(api, headers):
    async def send(method: str, path: str, body=None):
        r = await api.request(method, path, json=body, headers=headers)
        return r.status_code, (r.json() if r.content else None)

    return send


async def hire(ask, **x) -> dict:  # noqa: F811
    return await ask("PUT", "/employees/new", person(**x))


# ---------------------------------------------------------------- access rights

async def test_several_rights_of_a_person(api, ask):  # noqa: F811
    e = await hire(ask, roles=["postpress", "manager"], role=None)
    assert (e["role"], e["roles"]) == ("manager", ["manager", "postpress"])
    token = (await ask("POST", f"/employees/{e['id']}/link"))["token"]
    r = await api.post("/auth/link/accept", json={"token": token, "password": "correct horse"})
    his = by(api, {"Authorization": f"Bearer {r.json()['access_token']}"})
    me = (await his("GET", "/users/me"))[1]
    assert (me["role"]["role"], me["roles"], me["rights"]) == ("manager", ["manager", "postpress"], {})
    # a right taken from one of them stays because of the other
    await ask("PUT", "/system/permissions", {"stock:manager": False, "clients:manager": False, "preflight:postpress": True})
    assert (await his("GET", "/users/me"))[1]["rights"] == {"clients": False, "preflight": True}
    assert (await his("GET", "/contacts"))[0] == 403 and (await his("GET", "/stock/groups"))[0] == 200
    # one right again
    e = await ask("PUT", f"/employees/{e['id']}", {**e, "roles": ["postpress"]})
    assert (e["role"], e["roles"]) == ("postpress", ["postpress"])
    assert (await api.put("/employees/new", json=person(roles=[], role=None), headers=api.boss)).status_code == 422
    # the form of a new person sends an empty card
    assert (await api.put("/employees/new", json=person(email="blank@test.example", contactId=""), headers=api.boss)).status_code == 200


@pytest.fixture(autouse=True)
def _boss(api, boss):
    api.boss = boss


def test_any_right_is_enough_to_move_an_order():
    both = ("prepress", "postpress")
    for to in ("printing", "printed"):
        assert order_states.document_refusal(both, "execution", to, None, False) is None
    assert order_states.document_refusal(both, "printed", "done", None, False) is None
    assert order_states.document_refusal(("prepress",), "printed", "done", None, False) == order_states.NOT_YOURS
    assert order_states.journal_move(both, "printed", "postprint", None, False)
    assert not order_states.journal_move(("prepress",), "printed", "postprint", None, False)
    # what is not ready stops everybody but the admin
    assert order_states.document_refusal(both, "execution", "printing", None, False, "Немає спуску") == "Немає спуску"
    assert order_states.document_refusal(("admin", "prepress"), "execution", "printing", None, False, "Немає спуску") is None


# ---------------------------------------------------------------- an employee is a card

async def test_an_employee_has_a_card(api, ask):  # noqa: F811
    e = await hire(ask, name="Анна", lastname="Нова Довга", phone=PHONE)
    card = await ask("GET", f"/contacts/{e['contactId']}")
    assert (card["name"], card["lastname"], card["roles"], card["employeeId"]) == ("Анна Нова Довга", "Нова Довга", ["employee"], e["id"])
    assert card["points"] == [{"kind": "email", "value": "p@test.example"}, {"kind": "phone", "value": PHONE}]
    # not a client yet: only the search knows about the person
    assert (await ask("GET", "/contacts"))["total"] == 0 and (await ask("GET", "/clients/search"))["contacts"] == []
    assert [x["id"] for x in (await ask("GET", "/clients/search?q=нова"))["contacts"]] == [card["id"]]

    # the card changes the sign-in, a second phone does not
    points = [*tel(OTHER, PHONE), {"kind": "email", "value": "new@test.example"}]
    await ask("PUT", f"/contacts/{card['id']}", {"name": "Анна Марія Інша", "lastname": "Інша", "points": points})
    e = (await ask("GET", "/employees"))["employees"][-1]
    assert (e["name"], e["lastname"], e["phone"], e["email"]) == ("Анна Марія", "Інша", OTHER, "new@test.example")
    # and the employee changes the card: the main phone gives way, the second one stays
    await ask("PUT", f"/employees/{e['id']}", {**e, "phone": "+380500000003", "lastname": "Третя"})
    card = await ask("GET", f"/contacts/{card['id']}")
    assert card["name"] == "Анна Марія Третя"
    assert [p["value"] for p in card["points"] if p["kind"] == "phone"] == ["+380500000003", PHONE]
    # two people never have one login
    await hire(ask, email="second@test.example")
    wrong = [{"kind": "email", "value": "second@test.example"}]
    assert (await ask("PUT", f"/contacts/{card['id']}", {"points": wrong}, 409))["detail"] == "Такий e-mail уже використовується"
    assert (await ask("PUT", f"/contacts/{card['id']}", {"points": []}, 422))["detail"] == "Для входу в систему потрібен e-mail"


async def test_a_client_becomes_an_employee_and_a_double_is_only_marked(api, ask):  # noqa: F811
    c, _ = await add(ask, contact=contact("Анна Тестова", points=tel(PHONE)))
    double = await hire(ask, name="Анна", lastname="Тестова", phone=PHONE, email="double@test.example")
    assert double["contactId"] != c
    assert (await ask("GET", f"/contacts/{double['contactId']}"))["duplicateOf"] == c
    await ask("DELETE", f"/employees/{double['id']}", status=409)  # nothing else would be left on the card

    e = await hire(ask, name="Анна", lastname="Тестова", phone=OTHER, contactId=c)
    card = await ask("GET", f"/contacts/{c}")
    assert e["contactId"] == c and card["roles"] == ["client", "employee"]
    assert [p["value"] for p in card["points"]] == ["p@test.example", OTHER, PHONE]
    assert (await ask("GET", "/contacts"))["total"] == 1
    r = await api.put("/employees/new", json=person(email="z@test.example", contactId=c), headers=api.boss)
    assert (r.status_code, r.json()["detail"]) == (409, "Це вже працівник")
    # two employees are never one
    r = await api.post("/contacts/merge", json={"keepId": c, "mergeId": double["contactId"]}, headers=api.boss)
    assert r.status_code == 409


async def test_the_role_of_an_employee_added_by_mistake(api, ask):  # noqa: F811
    c, _ = await add(ask, contact=contact())
    e = await hire(ask, contactId=c, access={"enabled": False})
    r = await api.delete(f"/employees/{e['id']}", headers=api.boss)
    assert r.status_code == 204, r.text
    assert (await ask("GET", f"/contacts/{c}"))["roles"] == ["client"]
    # the e-mail is free again
    await hire(ask)
    me = (await ask("GET", "/employees"))["employees"][0]
    assert (await api.delete(f"/employees/{me['id']}", headers=api.boss)).status_code == 409
    e, his = await staff_of(api, api.boss, "manager")
    await api.post("/clients", json={"contact": contact("Хтось Інший")}, headers=his)
    await ask("PUT", f"/contacts/{e['contactId']}/roles", {"client": True})
    r = await api.delete(f"/employees/{e['id']}", headers=api.boss)
    assert r.status_code == 409 and "історія" in r.json()["detail"]


async def test_who_may_change_the_card_of_an_employee(api, ask):  # noqa: F811
    e, _ = await staff_of(api, api.boss, "postpress")
    quiet = await hire(ask, email="quiet@test.example", access={"enabled": False})
    _, h = await staff_of(api, api.boss, "manager")
    manager, url = by(api, h), f"/contacts/{e['contactId']}"
    card = (await manager("GET", url))[1]
    assert card["locked"] == ["name", "phone", "email"] and (await ask("GET", url))["locked"] == []
    # the manager keeps other things of the card
    address = {"id": "a", "label": "Самовивіз · 1", "type": "pickup", "isDefault": True}
    body = {"name": card["name"], "points": [*card["points"], *tel(PHONE)][:1], "addresses": [address]}
    assert (await manager("PUT", url, body))[0] == 200
    assert (await manager("PUT", url, {**body, "name": "Інше Імʼя"}))[0] == 403
    assert (await manager("PUT", url, {**body, "points": tel(PHONE)}))[0] == 403
    # «Працівники» gives the name, and the contacts of those who do not sign in
    await ask("PUT", "/system/permissions", {"employees:manager": True, "clients:manager": False})
    assert (await manager("GET", url))[1]["locked"] == ["phone", "email"]
    assert (await manager("PUT", url, {**body, "name": "Інше Імʼя"}))[0] == 200
    assert (await manager("PUT", url, {**body, "points": tel(PHONE)}))[0] == 403
    assert (await manager("PUT", f"/contacts/{quiet['contactId']}", {"points": tel(PHONE)}))[0] == 200
    # without the section of clients only the cards of employees open
    c, _ = await add(ask, contact=contact("Клієнт Перший"))
    assert (await manager("GET", f"/contacts/{c}"))[0] == 403
    # nobody becomes an admin through the card or the form
    assert (await manager("PUT", f"/employees/{quiet['id']}", {**quiet, "phone": PHONE, "email": "", "roles": ["admin"]}))[1]["roles"] == ["prepress"]
    assert (await manager("PUT", "/employees/new", person(email="x@test.example", roles=["prepress", "admin"])))[0] == 403


async def test_profile_changes_the_card(api, ask):  # noqa: F811
    e, h = await staff_of(api, api.boss, "postpress")
    me = by(api, h)
    body = {"name": "Нове", "lastname": "Прізвище", "email": "mine@test.example", "phone": PHONE, "telegram": "@mine_nick"}
    assert (await me("PUT", "/users/me", body))[0] == 200
    card = await ask("GET", f"/contacts/{e['contactId']}")
    assert card["name"] == "Нове Прізвище"
    assert {(p["kind"], p["value"]) for p in card["points"]} == {("email", "mine@test.example"), ("phone", PHONE), ("telegram", "@mine_nick")}


async def test_merging_an_employee_with_a_client(api, ask):  # noqa: F811
    e = await hire(ask, name="Анна", lastname="Тестова", phone=PHONE)
    c, co = await add(ask, contact=contact("А. Тестова", points=tel(OTHER)), company=company())
    for body in ({"keepId": c, "mergeId": e["contactId"], "fields": []},):
        card = await ask("POST", "/contacts/merge", body)
    assert (card["id"], card["name"], card["roles"], card["employeeId"]) == (c, "Анна Тестова", ["client", "employee"], e["id"])
    assert [p["value"] for p in card["points"] if p["kind"] == "phone"] == [PHONE, OTHER] and len(card["companies"]) == 1
    now = (await ask("GET", "/employees"))["employees"][-1]
    assert (now["contactId"], now["phone"], now["email"]) == (c, PHONE, "p@test.example")


# ---------------------------------------------------------------- suppliers

async def test_suppliers_are_cards(ask):  # noqa: F811
    d = await ask("GET", "/dictionaries")
    await ask("PUT", "/dictionaries", {**d, "suppliers": [{"id": "a", "name": "Папір А"}, {"id": "b", "name": "Папір Б"}]})
    a, b = await ask("GET", "/clients/suppliers")
    assert (a["name"], a["kind"], a["isClient"], a["items"], a["lastAt"]) == ("Папір А", "companies", False, 0, None)
    assert (await ask("GET", "/companies"))["total"] == 0
    url = f"/companies/{a['clientId']}"
    # the name is one for the card and the dictionary
    card = await ask("PUT", url, {"name": "Папір Новий", "phone": "0800000000"})
    assert card["roles"] == ["supplier"] and card["supplier"] == {"id": "a", "items": 0, "receipts": 0, "lastAt": None, "yearSum": 0}
    d = await ask("GET", "/dictionaries")
    assert [s["name"] for s in d["suppliers"]] == ["Папір Новий", "Папір Б"]
    assert (await ask("PUT", url, {"name": "папір б"}, 409))["detail"] == people.SUPPLIER_EXISTS
    d["suppliers"][0]["name"] = "Папір Третій"
    await ask("PUT", "/dictionaries", d)
    assert (await ask("GET", url))["name"] == "Папір Третій"
    assert [s["name"] for s in await ask("GET", "/clients/suppliers?q=третій")] == ["Папір Третій"]

    # entered as a supplier at once, without a contact
    new = await ask("POST", "/clients", {"company": {"name": "Папір В"}, "supplier": "companies", "client": False}, 201)
    assert (await ask("GET", f"/companies/{new['companyId']}"))["roles"] == ["supplier"]
    await ask("POST", "/clients", {"company": {"name": "Папір В"}, "supplier": "companies", "client": False}, 409)
    d = await ask("GET", "/dictionaries")
    await ask("PUT", "/dictionaries", {**d, "suppliers": [s for s in d["suppliers"] if s["name"] != "Папір В"]})
    # a supplier who buys is a client too, a client may supply
    assert (await ask("PUT", f"{url}/roles", {"supplier": False}, 409))["detail"] == people.ONE_ROLE
    assert (await ask("PUT", f"{url}/roles", {"client": True}))["roles"] == ["client", "supplier"]
    assert (await ask("GET", "/companies"))["total"] == 1
    assert (await ask("PUT", f"{url}/roles", {"supplier": False}))["roles"] == ["client"]
    c, _ = await add(ask, contact=contact("Анна Тестова"))
    assert (await ask("PUT", f"/contacts/{c}/roles", {"supplier": True, "client": False}))["roles"] == ["supplier"]
    assert [(s["name"], s["kind"]) for s in await ask("GET", "/clients/suppliers")] == [("Папір Б", "companies"), ("Анна Тестова", "contacts")]
    # out of the dictionary — a card nobody needs goes with it
    d = await ask("GET", "/dictionaries")
    await ask("PUT", "/dictionaries", {**d, "suppliers": d["suppliers"][1:]})
    await ask("GET", f"/companies/{b['clientId']}", status=404)


async def test_a_supplier_with_supplies(store):  # noqa: F811
    [s] = await store("GET", "/clients/suppliers")
    await store("POST", "/stock/receipts", receipt((1, "s0", 2, 250, 12)))
    url = f"/companies/{s['clientId']}"
    [supply] = await store("GET", f"/clients{url}/supplies")
    assert (supply["number"], supply["state"], supply["amount"]) == ("ПН-1", "posted", 6000)
    assert (await store("GET", url))["supplier"] | {"lastAt": None} == {"id": "s1", "items": 0, "receipts": 1, "lastAt": None, "yearSum": 6000}
    await store("PUT", f"{url}/roles", {"client": True})
    assert (await store.no("PUT", f"{url}/roles", {"supplier": False}))[1] == "«Папірус» стоїть у надходженнях складу"

    # another supplier joined with it: the documents and the learned names go to the one that stays
    d = await store("GET", "/dictionaries")
    await store("PUT", "/dictionaries", {**d, "suppliers": [*d["suppliers"], {"id": "s2", "name": "ТОВ «Папірус»"}]})
    second = (await store("GET", "/clients/suppliers"))[1]["clientId"]
    assert (await store("GET", f"/companies/{second}"))["duplicateOf"] == s["clientId"]
    kept = await store("POST", "/companies/merge", {"keepId": second, "mergeId": s["clientId"], "fields": []})
    assert (kept["roles"], kept["supplier"]["id"], kept["supplier"]["receipts"]) == (["client", "supplier"], "s2", 1)
    assert [x["id"] for x in await store("GET", "/clients/suppliers")] == ["s2"]


async def test_an_order_makes_a_client(shop, calculator):  # noqa: F811
    e = await shop("PUT", "/employees/new", person(phone=OTHER))
    assert (await shop("GET", "/contacts"))["total"] == 1
    await shop.order(contact_id=e["contactId"], payer_company_id=None)
    assert (await shop("GET", f"/contacts/{e['contactId']}"))["roles"] == ["client", "employee"]
    code, why = await shop.no("PUT", f"/contacts/{e['contactId']}/roles", {"client": False})
    assert code == 409 and "замовлення" in why


async def test_cards_of_what_was_entered_before(ask):  # noqa: F811
    c, _ = await add(ask, contact=contact("Анна Тестова", points=tel(PHONE)))
    e = await hire(ask, name="Анна", lastname="Тестова", phone=PHONE)
    d = await ask("GET", "/dictionaries")
    await ask("PUT", "/dictionaries", {**d, "suppliers": [{"id": "a", "name": "Папір А"}]})
    async with seeds.AsyncSessionLocal() as db:
        # as it was before the update
        await db.execute(update(Employees).values(contact_id=None))
        await db.execute(update(DictionaryRows).values(company_id=None))
        for x in (await db.execute(select(Contacts).where(Contacts.is_client.is_(False)))).scalars():
            await db.delete(x)
        for x in (await db.execute(select(ClientCompanies))).scalars():
            await db.delete(x)
        await db.commit()
    for _ in range(2):  # the second start changes nothing
        await seeds.seed_staff()
        rows = (await ask("GET", "/employees"))["employees"]
        assert all(x["contactId"] for x in rows)
        mine = next(x for x in rows if x["id"] == e["id"])
        card = await ask("GET", f"/contacts/{mine['contactId']}")
        assert (card["name"], card["duplicateOf"], card["roles"]) == ("Анна Тестова", c, ["employee"])
        assert [s["name"] for s in await ask("GET", "/clients/suppliers")] == ["Папір А"]
        assert (await ask("GET", "/contacts"))["total"] == 1


# ---------------------------------------------------------------- skills and work handed over

async def test_skills_of_one_person(works):  # noqa: F811
    await works("PUT", "/work-ops", works.norms)
    first, second = (f"/employees/{i}/skills" for i in works.people)
    assert {s["key"]: s["level"] for s in await works("GET", first)} == {works.print: "main", works.cut: "none", works.film: "none", "pack": "none"}
    got = {s["key"]: s["level"] for s in await works("PUT", first, {works.cut: "backup", works.film: "main", works.print: "none"})}
    assert got == {works.print: "none", works.cut: "backup", works.film: "main", "pack": "none"}
    # the norms and the other people are as they were
    ops = {o["key"]: o for o in await works("GET", "/work-ops")}
    assert ops[works.cut]["people"] == {works.people[1]: "main", works.people[0]: "backup"} and ops[works.cut]["perHour"] == 200
    assert (ops[works.film]["setupMin"], ops[works.film]["perHour"]) == (10, None)
    assert {s["key"]: s["level"] for s in await works("GET", second)}[works.cut] == "main"
    assert (await works.no("PUT", first, {"nom:x": "main"}))[0] == 422


async def test_a_worker_hands_the_work_over(api, boss, works, clock):  # noqa: F811
    await works("PUT", "/work-ops", works.norms)
    await works.order(items=[line(qty=100)])
    await pay(works, "O-0001")
    await tick()
    e, h = await staff_of(api, boss, "postpress")
    worker = by(api, h)
    path = f"/production/tasks/O-0001:0:{works.cut}"
    assert (await worker("PUT", path, {"employeeId": works.people[0], "start": None}))[0] == 204
    cut = lambda p: next(t for t in p["plans"][0]["tasks"] if t["kind"] == "cut")  # noqa: E731
    task = cut(await works("GET", "/production/plan?from=2030-01-14"))
    assert task["employeeId"] == works.people[0]
    assert (task["moved"]["by"], task["moved"]["was"]) == ("Тест Тестовий", "Друга Тестовий")
    event = next(x for x in (await works("GET", "/orders/O-0001/history"))["events"] if x["text"].startswith("Роботу передано"))
    assert (event["old"], event["new"]) == ("Друга Тестовий", "Перший Тестовий")
    # back to the automatic plan
    assert (await worker("PUT", path, {}))[0] == 204
    task = cut(await works("GET", "/production/plan?from=2030-01-14"))
    assert (task["employeeId"], task["moved"]) == (works.people[1], None)
    assert (await worker("PUT", path, {"employeeId": e["id"], "start": None}))[0] == 204
    # only the settings of the plan are for the admin
    assert (await worker("PUT", "/production/settings", {}))[0] == 403
