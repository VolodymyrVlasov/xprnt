"""Sign-in of employees: the first password by a link, wrong passwords, the reset and the switch."""
from datetime import timedelta

import pytest

from src.config import Settings
from src.services import access
from tests.conftest import BOSS, PASSWORD, bearer, person


async def add(api, boss, **x) -> dict:
    r = await api.put("/employees/new", json=person(**x), headers=boss)
    assert r.status_code == 200, r.text
    return r.json()


async def let_in(api, boss, e: dict) -> dict:
    token = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()["token"]
    return bearer(await api.post("/auth/link/accept", json={"token": token, "password": PASSWORD}))


async def login(api, email=BOSS, password=PASSWORD):
    return await api.post("/auth/login", json={"email": email, "password": password})


async def test_first_admin_sets_the_password_once(api, boss):
    assert (await api.get("/users/me", headers=boss)).json()["email"] == BOSS
    again = await api.post("/auth/link/accept", json={"token": api.link, "password": PASSWORD})
    assert (again.status_code, again.json()["detail"]) == (410, "Посилання більше не діє")
    assert (await login(api, BOSS.upper())).status_code == 200


async def test_link_of_an_employee(api, boss):
    e = await add(api, boss)
    assert e["access"]["enabled"] and e["access"]["state"] == "new" and e["access"]["linkUntil"] is None
    first = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()
    second = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()
    assert first["token"] == second["token"] and first["employee"]["access"]["linkUntil"]
    check = await api.post("/auth/link/check", json={"token": first["token"]})
    assert check.json() == {"name": "Тест Тестовий", "email": "p@test.example"}
    short = await api.post("/auth/link/accept", json={"token": first["token"], "password": "1234567"})
    assert short.status_code == 422
    me = await api.post("/auth/link/accept", json={"token": first["token"], "password": PASSWORD})
    assert (await api.get("/users/me", headers=bearer(me))).json()["role"]["role"] == "prepress"
    row = next(x for x in (await api.get("/employees", headers=boss)).json()["employees"] if x["id"] == e["id"])
    assert row["access"]["state"] == "active" and row["access"]["lastLoginAt"] and not row["access"]["linkUntil"]
    assert (await api.post(f"/employees/{e['id']}/link", headers=boss)).status_code == 409


async def test_link_expires(api, boss, monkeypatch):
    e = await add(api, boss)
    now = access.utcnow()
    monkeypatch.setattr(access, "utcnow", lambda: now - timedelta(days=8))
    old = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()["token"]
    monkeypatch.undo()
    assert (await api.post("/auth/link/check", json={"token": old})).status_code == 410
    new = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()["token"]
    assert new != old and (await api.post("/auth/link/check", json={"token": new})).status_code == 200


async def test_an_access_token_is_not_a_link(api, boss):
    token = boss["Authorization"].removeprefix("Bearer ")
    assert (await api.post("/auth/link/accept", json={"token": token, "password": PASSWORD})).status_code == 410


async def test_switch_closes_the_program_at_once(api, boss):
    e = await add(api, boss)
    his = await let_in(api, boss, e)
    assert (await api.get("/employees", headers=his)).status_code == 200
    off = await api.put(f"/employees/{e['id']}", json={**e, "access": {"enabled": False}}, headers=boss)
    assert off.json()["access"]["changedBy"] == "Адміністратор" and off.json()["access"]["enabled"] is False
    assert (await api.get("/employees", headers=his)).status_code == 401
    assert (await api.post("/auth/refresh")).status_code == 401
    # the reason is told only to the one who knows the password
    r = await login(api, "p@test.example")
    assert (r.status_code, r.json()["detail"]) == (403, "Вхід вимкнено")
    assert (await login(api, "p@test.example", "wrong")).status_code == 401
    on = await api.put(f"/employees/{e['id']}", json={**e, "access": {"enabled": True}}, headers=boss)
    assert on.status_code == 200 and (await login(api, "p@test.example")).status_code == 200


async def test_reset(api, boss):
    e = await add(api, boss)
    his = await let_in(api, boss, e)
    r = await api.post(f"/employees/{e['id']}/reset", headers=boss)
    assert r.json()["employee"]["access"]["state"] == "reset"
    assert (await api.get("/users/me", headers=his)).status_code == 401
    assert (await login(api, "p@test.example")).status_code == 401
    assert (await api.post("/auth/link/accept", json={"token": r.json()["token"], "password": "another one"})).status_code == 200


@pytest.mark.parametrize("email", [BOSS, "nobody@test.example"])
async def test_five_wrong_passwords(api, boss, email):
    said = [await login(api, email, "wrong") for _ in range(5)]
    assert [r.status_code for r in said] == [401, 401, 401, 401, 429]
    assert said[0].json()["detail"].startswith("Залишилось 4 спроби")
    assert said[3].json()["detail"].startswith("Залишилось 1 спроба")
    assert (await login(api, email)).status_code == 429


async def test_admin_cannot_lock_himself_out(api, boss):
    me = (await api.get("/employees", headers=boss)).json()["employees"][0]
    me = {**me, "lastname": "Перший"}
    assert (await api.put(f"/employees/{me['id']}", json=me, headers=boss)).status_code == 200
    for change in ({"roles": ["manager"]}, {"access": {"enabled": False}}):
        assert (await api.put(f"/employees/{me['id']}", json={**me, **change}, headers=boss)).status_code == 409
    assert (await api.post(f"/employees/{me['id']}/reset", headers=boss)).status_code == 409


async def test_only_the_admin_manages_access(api, boss):
    e = await add(api, boss, role="manager")
    other = await add(api, boss, email="q@test.example")
    his = await let_in(api, boss, e)
    people = (await api.get("/employees", headers=his)).json()["employees"]
    assert len(people) == 3 and all(p["access"] is None for p in people)
    calls = [
        api.put(f"/employees/{e['id']}", json={**e, "roles": ["admin"]}, headers=his),
        api.post(f"/employees/{other['id']}/link", headers=his),
        api.post(f"/employees/{other['id']}/reset", headers=his),
        api.put(f"/users/{other['id']}", json={"phone1": "0501112233"}, headers=his),
        api.get("/branches", headers=his),
        api.put("/branches/new", json={}, headers=his),
    ]
    assert [(await c).status_code for c in calls[:5]] == [403] * 5
    assert (await calls[5]).status_code in (403, 422)


async def test_client_sees_no_employees(api, boss):
    r = await api.post(
        "/auth/register",
        json={"email": "c@test.example", "password": PASSWORD, "name": "К", "lastname": "К", "phone1": "0671112233"},
    )
    for path in ("/employees", "/branches/mine", "/references/branches"):
        assert (await api.get(path, headers=bearer(r))).status_code == 403


async def test_profile_password_and_sessions(api, boss):
    second = bearer(await login(api))
    r = await api.get("/users/me/access", headers=boss)
    assert [s["current"] for s in r.json()["sessions"]].count(True) == 1 and len(r.json()["sessions"]) == 2
    assert (await api.post("/users/me/password", json={"current": "no", "next": "new password"}, headers=boss)).status_code == 422
    r = await api.post("/users/me/password", json={"current": PASSWORD, "next": "new password"}, headers=boss)
    assert r.status_code == 200 and len(r.json()["sessions"]) == 1
    assert (await api.get("/users/me", headers=second)).status_code == 401
    third = bearer(await login(api, password="new password"))
    other = next(s["id"] for s in (await api.get("/users/me/access", headers=boss)).json()["sessions"] if not s["current"])
    assert (await api.delete(f"/users/me/sessions/{other}", headers=boss)).status_code == 200
    assert (await api.get("/users/me", headers=third)).status_code == 401


async def test_refresh_and_logout(api, boss):
    r = await api.post("/auth/refresh")
    assert (await api.get("/users/me", headers=bearer(r))).status_code == 200
    await api.post("/auth/logout")
    assert (await api.get("/users/me", headers=boss)).status_code == 401


def test_default_secret_is_refused_outside_of_dev():
    with pytest.raises(ValueError):
        Settings(ENV="production", JWT_SECRET="change_me_in_production")
