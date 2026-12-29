"""«Компанії» and «Права доступу»."""
import pytest

from src.services.own_companies import edrpou_valid, iban_valid, rnokpp_valid
from tests.conftest import PASSWORD, bearer, branch, person


def company(**x) -> dict:
    return {
        "form": "fop", "name": "Тестовий Тест Тестович", "code": "", "vatCode": "", "address": "", "director": "",
        "tax": "single2", "vat": False, "retail": True, "otherIncome": {"year": 0, "amount": 0}, "isDefault": True,
        "accounts": [], **x,
    }


async def staff_of(api, boss, role: str) -> tuple[dict, dict]:
    e = (await api.put("/employees/new", json=person(role=role, email=f"{role}@test.example"), headers=boss)).json()
    token = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()["token"]
    return e, bearer(await api.post("/auth/link/accept", json={"token": token, "password": PASSWORD}))


def test_codes():
    assert iban_valid("UA620000000000000000000000001") and not iban_valid("UA630000000000000000000000001")
    assert edrpou_valid("00000000") and not edrpou_valid("00000001")
    assert rnokpp_valid("0000000000") and not rnokpp_valid("0000000001")


async def test_companies(api, boss):
    put = lambda i, **x: api.put(f"/own-companies/{i}", json=company(**x), headers=boss)  # noqa: E731
    assert (await put("new", isDefault=False)).status_code == 422
    first = (await put("new", code="0000000000", accounts=[{"id": "a", "iban": "ua62 0000 0000 0000 0000 0000 0000 1", "isMain": True}])).json()
    assert first["accounts"][0]["iban"] == "UA620000000000000000000000001"
    assert (await put("new", code="0000000000")).status_code == 409
    assert (await put("new", code="0000000001")).json()["detail"] == "Перевірте РНОКПП"
    # the 2nd group cannot pay VAT, a legal entity cannot be in it
    second = (await put("new", form="tov", tax="single2", vat=True, vatCode="123456789012", director="Д")).json()
    assert (second["tax"], second["vat"], second["director"]) == ("single3", True, "Д")
    state = (await api.get("/own-companies", headers=boss)).json()
    assert [c["isDefault"] for c in state["companies"]] == [False, True]
    assert (await put(second["id"], isDefault=False)).status_code == 422
    assert (await put(first["id"], code="0000000000")).status_code == 200


async def test_rights_are_checked_by_the_server(api, boss):
    e, his = await staff_of(api, boss, "manager")
    assert (await api.get("/own-companies", headers=his)).status_code == 403
    assert (await api.get("/system/permissions", headers=his)).status_code == 403
    r = await api.put("/system/permissions", json={"companies:manager": True, "orders:manager": True}, headers=boss)
    assert r.json() == {"companies:manager": True}  # the second one is the default
    assert (await api.get("/own-companies", headers=his)).status_code == 200
    assert (await api.get("/users/me", headers=his)).json()["rights"] == {"companies": True}
    for wrong in ({"purge:manager": True}, {"nothing:manager": True}, {"orders:admin": False}):
        assert (await api.put("/system/permissions", json=wrong, headers=boss)).status_code == 422
    assert (await api.put("/system/permissions", json={}, headers=boss)).json() == {}
    assert (await api.get("/own-companies", headers=his)).status_code == 403


async def test_visible_branches(api, boss):
    await api.put("/branches/new", json=branch(), headers=boss)
    _, his = await staff_of(api, boss, "manager")
    assert len((await api.get("/branches/mine", headers=his)).json()["branches"]) == 2
    await api.put("/system/permissions", json={"branches_all:manager": False}, headers=boss)
    mine = (await api.get("/branches/mine", headers=his)).json()
    assert len(mine["branches"]) == 1 and mine["initial"] == mine["home"]


async def test_employees_section_does_not_give_admin_rights(api, boss):
    """A manager with «Працівники» edits people, but not their sign-in."""
    e, his = await staff_of(api, boss, "manager")
    admin = (await api.get("/employees", headers=boss)).json()["employees"][0]
    await api.put("/system/permissions", json={"employees:manager": True}, headers=boss)
    r = await api.put(f"/employees/{e['id']}", json={**e, "title": "Старший менеджер", "role": "admin"}, headers=his)
    assert (r.status_code, r.json()["title"], r.json()["role"], r.json()["access"]) == (200, "Старший менеджер", "manager", None)
    off = {**admin, "title": "А", "lastname": "А", "access": {"enabled": False}}
    assert (await api.put(f"/employees/{admin['id']}", json=off, headers=his)).status_code == 200
    assert (await api.get("/users/me", headers=boss)).json()["role"]["role"] == "admin"
    taken = {**admin, "lastname": "А", "phone": "+380501112233"}
    assert (await api.put(f"/employees/{admin['id']}", json=taken, headers=his)).status_code == 403
    assert (await api.put("/employees/new", json=person(role="admin"), headers=his)).status_code == 403
    new = await api.put("/employees/new", json=person(), headers=his)
    assert new.status_code == 200
    assert (await api.post(f"/employees/{new.json()['id']}/link", headers=his)).status_code == 403
    row = next(x for x in (await api.get("/employees", headers=boss)).json()["employees"] if x["id"] == new.json()["id"])
    assert row["access"]["enabled"] is False


@pytest.mark.parametrize("role", ["prepress", "postpress"])
async def test_worker_edits_nothing(api, boss, role):
    e, his = await staff_of(api, boss, role)
    assert (await api.put(f"/employees/{e['id']}", json=e, headers=his)).status_code == 403
    assert (await api.put(f"/shifts/{e['id']}/2027-01-04", json={}, headers=his)).status_code == 403
