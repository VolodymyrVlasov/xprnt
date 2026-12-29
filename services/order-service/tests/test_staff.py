"""Employees, branches, schedules, shifts; «Розподілити порівну» against the numbers of admin-v2."""
import json
from datetime import timedelta
from pathlib import Path

import pytest

from src.services import staff
from src.services.work_hours import distribute
from tests.conftest import branch, person

VECTORS = json.loads((Path(__file__).parent / "data" / "distribute_vectors.json").read_text())


@pytest.mark.parametrize("case", VECTORS["cases"])
def test_distribute_as_in_the_admin_panel(case):
    from datetime import date

    inp = {**case["input"], "from": date.fromisoformat(case["input"]["from"]), "to": date.fromisoformat(case["input"]["to"])}
    by_id = {p["id"]: p for p in VECTORS["people"]}
    people = [by_id[i] for i in inp["ids"]]
    got = distribute(people, VECTORS["branch"], inp, lambda e, d: d.isoformat() in case["busy"].get(e["id"], []))
    assert got == case["result"]


@pytest.mark.parametrize(
    ("change", "status", "message"),
    [
        ({"name": " "}, 422, "Вкажіть імʼя й прізвище"),
        ({"title": ""}, 422, "Вкажіть посаду"),
        ({"email": ""}, 422, "Для входу в систему потрібен e-mail"),
        ({"email": "a@b"}, 422, "Перевірте e-mail"),
        ({"phone": "123"}, 422, "Перевірте номер телефону"),
        ({"email": "BOSS@test.example"}, 409, "Такий e-mail уже використовується"),
        ({"role": "client"}, 422, None),
        ({"branchId": "nope"}, 422, "Такої філії вже немає"),
        ({"absences": [{"id": "1", "type": "sick", "from": "2027-01-05", "to": "2027-01-04"}]}, 422, None),
    ],
)
async def test_wrong_employee(api, boss, change, status, message):
    r = await api.put("/employees/new", json=person(**change), headers=boss)
    assert r.status_code == status, r.text
    if message:
        assert r.json()["detail"] == message


async def test_without_sign_in_no_email_is_needed(api, boss):
    for _ in range(2):
        r = await api.put("/employees/new", json=person(email="", access={"enabled": False}), headers=boss)
        assert r.status_code == 200 and r.json()["email"] == ""


async def test_employee_keeps_what_is_saved(api, boss):
    schedule = (
        await api.put(
            "/work-schedules/new",
            json={"id": "", "name": "5/2", "rule": {"type": "weekly", "from": "2026-12-28", "weeks": [{"1": {"start": "10:00", "end": "19:00"}}]}},
            headers=boss,
        )
    ).json()
    job = {"rule": {"type": "cycle", "from": "2027-01-05", "on": 3, "off": 3, "start": "08:00", "end": "20:00"}, "travelMin": 30}
    absences = [{"id": "1", "type": "vacation", "from": "2027-01-04", "to": "2027-01-10"}]
    body = person(phone="050 111 22 33", scheduleId=schedule["id"], otherJob=job, absences=absences)
    e = (await api.put("/employees/new", json=body, headers=boss)).json()
    state = (await api.get("/employees", headers=boss)).json()
    assert next(x for x in state["employees"] if x["id"] == e["id"]) == e
    assert (e["phone"], e["otherJob"], e["absences"], e["scheduleId"]) == ("+380501112233", job, absences, schedule["id"])
    assert state["schedules"] == [schedule]
    r = await api.delete(f"/work-schedules/{schedule['id']}", headers=boss)
    assert (r.status_code, r.json()["detail"]) == (409, "За цим графіком працюють: Тест Тестовий")


async def test_branches_and_what_people_see(api, boss):
    first = (await api.get("/branches", headers=boss)).json()[0]
    second = await api.put("/branches/new", json=branch(), headers=boss)
    assert second.status_code == 200, second.text
    second = second.json()
    assert (await api.put("/branches/new", json=branch(name="друга"), headers=boss)).status_code == 422
    e = (await api.put("/employees/new", json=person(branchId=second["id"]), headers=boss)).json()
    token = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()["token"]
    his = await api.post("/auth/link/accept", json={"token": token, "password": "12345678"})
    his = {"Authorization": f"Bearer {his.json()['access_token']}"}
    mine = (await api.get("/branches/mine", headers=his)).json()
    assert [b["id"] for b in mine["branches"]] == [second["id"]] and mine["initial"] == second["id"] and not mine["all"]
    seen = await api.get("/employees", headers={**his, "X-Branch-Id": first["id"]})
    assert [x["id"] for x in seen.json()["employees"]] == [e["id"]]
    assert (await api.get("/branches/mine", headers=boss)).json()["initial"] == "all"
    assert (await api.get("/references/branches", headers=his)).json()[1]["hours"] == "Пн–пт 10:00–19:00"
    rows = (await api.get("/branches", headers=boss)).json()
    assert [r["employees"] for r in rows] == [1, 1]


async def test_shifts(api, boss):
    first = (await api.get("/branches", headers=boss)).json()[0]["id"]
    second = (await api.put("/branches/new", json=branch(), headers=boss)).json()["id"]
    e = (await api.put("/employees/new", json=person(branchId=first, extraBranchIds=[second]), headers=boss)).json()
    day = (staff.today() + timedelta(days=3)).isoformat()
    url = f"/shifts/{e['id']}/{day}"

    async def shifts():
        return (await api.get("/employees", headers=boss)).json()["shifts"].get(e["id"], {})

    hours = {"start": "10:00", "end": "15:00", "branchId": second}
    assert (await api.put(url, json={"hours": {**hours, "end": "09:00"}}, headers=boss)).status_code == 422
    assert (await api.put(url, json={"hours": hours}, headers=boss)).json() == {"unpinned": 0}
    assert await shifts() == {day: hours}
    r = await api.put(f"/employees/{e['id']}", json={**e, "extraBranchIds": []}, headers=boss)
    assert r.status_code == 409 and r.json()["detail"].startswith("Є зміни у філії «Друга»")
    await api.put(url, json={"hours": None}, headers=boss)
    assert await shifts() == {day: None}
    await api.put(url, json={}, headers=boss)
    assert await shifts() == {}


async def test_distribute_saves_shifts(api, boss):
    at = (await api.get("/branches", headers=boss)).json()[0]["id"]
    ids = [(await api.put("/employees/new", json=person(email=f"{i}@test.example"), headers=boss)).json()["id"] for i in range(2)]
    body = {"branchId": at, "ids": ids, "from": "2027-01-04", "to": "2027-01-10", "minShiftMin": 180, "maxWeekMin": None, "equalDays": True}
    r = await api.post("/shifts/distribute", json=body, headers=boss)
    assert r.status_code == 200, r.text
    assert (await api.get("/employees", headers=boss)).json()["shifts"] == {}
    await api.post("/shifts/distribute", json={**body, "apply": True}, headers=boss)
    saved = (await api.get("/employees", headers=boss)).json()["shifts"]
    assert set(saved) == set(ids) and all(h["branchId"] == at for d in saved.values() for h in d.values() if h)
    assert (await api.post("/shifts/distribute", json={**body, "to": "2028-01-10"}, headers=boss)).status_code == 422
