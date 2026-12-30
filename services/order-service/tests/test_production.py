"""«Графік робіт»: norms, the queue, the nearest ready time, the exact time after the payment."""
from datetime import datetime

import pytest

from src import seeds
from src.schemas.constructor import CalculatedLine
from src.services import order_journal, order_messages, orders, production
from src.services.staff import KYIV
from tests.conftest import branch, person, staff_of
from tests.test_catalog import call, item, machine, option, paper  # noqa: F401
from tests.test_orders import PRODUCT, Shop, line, shop  # noqa: F401

WEEK = {"type": "weekly", "from": "2030-01-07", "weeks": [{d: {"start": "10:00", "end": "19:00"} for d in range(1, 6)}]}


class Clock:
    """A Monday of 2030."""

    def set(self, day: int, hour: int, minute: int = 0) -> None:
        self.now = datetime(2030, 1, day, hour, minute, tzinfo=KYIV).astimezone(production.utcnow().tzinfo)


@pytest.fixture
def clock(monkeypatch) -> Clock:
    c = Clock()
    c.set(14, 10)
    for module in (production, order_messages, order_journal):
        monkeypatch.setattr(module, "utcnow", lambda: c.now)
    return c


@pytest.fixture
async def works(shop, call, paper, clock, monkeypatch) -> Shop:  # noqa: F811
    """A press 100 sheets an hour and a cutter 200, one worker for each; `ask.steps(sheets)` — the work of a line."""
    press = await call("POST", "/equipment/items", machine(options=[option(sides=1)]), 201)
    cutter = await call("POST", "/equipment/items", machine(name="Різак", shortName="", options=[option(name="Різка")]), 201)
    film = await call("POST", "/nomenclature/nodes", {"kind": "group", "name": "Плівка", "parentId": paper["folderId"]}, 201)
    gloss = await call("POST", "/nomenclature/items", item(film["id"], name="Глянець"), 201)
    await call("POST", "/nomenclature/items", item(paper["id"]), 201)
    finishing = {
        "print": [{"equipmentId": press["id"], "modes": [press["options"][0]["id"]]}],
        "cut": [{"equipmentId": cutter["id"], "modes": [cutter["options"][0]["id"]]}],
        "coatings": [{"groupId": film["id"], "variants": [gloss["id"]]}],
    }
    await call("PUT", f"/nomenclature/groups/{paper['id']}", {**paper, "finishing": finishing, "applyToItems": True, "keepIndividual": True})
    week = (await call("PUT", "/work-schedules/new", {"name": "Пн–пт", "rule": WEEK}))["id"]
    people = [
        await call("PUT", "/employees/new", person(name=n, email=f"{n}@test.example", scheduleId=week, access={"enabled": False}))
        for n in ("Перший", "Друга")
    ]
    shop.print, shop.cut = f"eq:{press['id']}/{press['options'][0]['id']}", f"eq:{cutter['id']}/{cutter['options'][0]['id']}"
    shop.film, shop.press, shop.cutter, shop.people = f"nom:{film['id']}", press, cutter, [p["id"] for p in people]
    shop.norms = [
        {"key": shop.print, "setupMin": 0, "perHour": 100, "people": {shop.people[0]: "main"}},
        {"key": shop.cut, "setupMin": 0, "perHour": 200, "people": {shop.people[1]: "main"}},
        {"key": "pack", "setupMin": 10, "perHour": None, "people": {shop.people[1]: "main"}},
    ]
    shop.home = (await call("GET", "/branches/mine"))["home"]
    shop.steps = lambda sheets: [{"op": shop.print, "qty": sheets}, {"op": shop.cut, "qty": sheets}]

    async def answer(_, product_id, values):
        """`quantity` of a line — its sheets"""
        return CalculatedLine(
            product_id=product_id, product_name="", template_key="sheet", unit="шт", qty=values["quantity"], price=values["price"],
            materials=[], consumption=[], minutes=0, work={"steps": shop.steps(values["quantity"]), "dryHours": 0}, calc={},
        )

    monkeypatch.setattr(orders, "calculate_line", answer)
    return shop


async def tick() -> None:
    async with seeds.AsyncSessionLocal() as db:
        await production.advance(db)


def times(plan: dict) -> dict[str, tuple]:
    """«O-0001:print» → from, to"""
    return {
        f"{t['order']}:{t['kind']}": (t["segments"][0]["start"][8:], t["segments"][-1]["end"][8:])
        for t in plan["plans"][0]["tasks"]
    }


async def pay(ask: Shop, number: str) -> dict:
    due = (await ask("GET", f"/orders/{number}/money"))["due"]
    await ask("POST", f"/orders/{number}/payments", {"method": "bank", "amount": due}, 201)
    return await ask("GET", f"/orders/{number}")


async def test_operations_and_norms(works):
    ops = {o["key"]: o for o in await works("GET", "/work-ops")}
    assert set(ops) == {works.print, works.cut, works.film, "pack"}
    assert (ops[works.cut]["kind"], ops[works.cut]["machineName"], ops[works.cut]["isDefault"]) == ("cut", "Різак", True)
    assert (ops[works.film]["kind"], ops[works.film]["machineId"], ops[works.film]["unit"]) == ("coat", None, "арк")
    lam = {"key": works.film, "setupMin": 10, "perHour": 300, "people": {}, "machineId": works.cutter["id"]}
    saved = {o["key"]: o for o in await works("PUT", "/work-ops", [*works.norms, lam])}
    assert (saved[works.print]["perHour"], saved[works.print]["isDefault"], saved[works.film]["machineName"]) == (100, False, "Різак")
    # a form that does not send the machine keeps it
    lam.pop("machineId")
    assert {o["key"]: o for o in await works("PUT", "/work-ops", [lam])}[works.film]["machineId"] == works.cutter["id"]
    assert await works.no("PUT", "/work-ops", [{**lam, "key": "nom:x"}]) == (422, "Операції вже немає")
    assert (await works.no("PUT", "/work-ops", [{**lam, "perHour": 0}]))[0] == 422
    stranger = {**lam, "people": {works.home: "main"}}
    assert (await works.no("PUT", "/work-ops", [stranger]))[0] == 422


async def test_nearest_ready_time_looks_at_the_queue(works, clock):
    ask = lambda sheets, **x: works("POST", "/production/ready", {"items": [{"steps": works.steps(sheets), "dryHours": 0}], **x})  # noqa: E731
    # nobody has the norms yet
    r = await ask(100)
    assert (r["readyAt"], {b["reason"] for b in r["blocked"]}) == (None, {"Немає виконавця"})
    await works("PUT", "/work-ops", works.norms)
    r = await ask(100)
    # print 10–11, cut 11–11:30, packing 10 minutes
    assert (r["workEnd"], r["readyAt"], r["standardAt"], r["workMin"]) == ("2030-01-14T11:40", "2030-01-14T18:00", "2030-01-14T18:00", 100)
    assert r["productionBranchId"] == works.home == r["branches"][0]["branchId"]
    # an unpaid order takes no time, a paid one does
    await works.order(items=[line(qty=700)])
    assert (await ask(100))["readyAt"] == "2030-01-14T18:00"
    await pay(works, "O-0001")
    r = await ask(100)
    assert (r["workEnd"], r["readyAt"]) == ("2030-01-14T18:40", "2030-01-15T18:00")
    # its own time for the order in the queue
    assert (await ask(700, order="O-0001"))["tasks"][0]["order"] == "O-0001"
    # paid after 12:00 — the next day
    clock.set(14, 12, 1)
    assert (await ask(10))["standardAt"] == "2030-01-15T18:00"
    assert (await works.no("POST", "/production/ready", {"items": [], "branchId": PRODUCT}))[0] == 422


async def test_exact_time_after_the_payment(works, clock):
    await works("PUT", "/work-ops", works.norms)
    today, chosen = "2030-01-14T16:00:00Z", "2030-01-18T10:00:00Z"
    await works.order(deadline=today, items=[line(qty=400)])
    await works.order(deadline=today, items=[line(qty=200)])
    await works.order(deadline=chosen, items=[line(qty=100)])
    at = lambda d: d["finish_at"][:16]  # noqa: E731
    # the first one keeps the promised time, the second waits for it, a later day chosen by the manager stays
    assert at(await pay(works, "O-0001")) == today[:16]
    d = await pay(works, "O-0002")
    assert (d["status"], at(d)) == ("execution", "2030-01-15T16:00")
    assert at(await pay(works, "O-0003")) == chosen[:16]
    e = next(e for e in (await works("GET", "/orders/O-0002/history"))["events"] if e["text"] == "Дедлайн за графіком після оплати")
    assert (e["old"], e["new"]) == ("14.01.2030 18:00", "15.01.2030 18:00")
    assert not [e for e in (await works("GET", "/orders/O-0001/history"))["events"] if "за графіком" in e["text"]]
    # «Повторити» has no deadline: the payment gives it one
    await works("POST", "/orders/O-0003/repeat", {"with_changes": False}, 201)
    assert (await pay(works, "O-0004"))["finish_at"]


async def test_the_deadline_stays_while_there_are_no_norms(works):
    await works.order()
    assert (await pay(works, "O-0001"))["finish_at"].startswith("2030-01-15T16:00")


async def test_text_before_the_payment(works, clock):
    await works("PUT", "/work-ops", works.norms)
    text = lambda n: works("GET", f"/orders/{n}/confirmation")  # noqa: E731
    today = "2030-01-14T16:00:00Z"
    await works.order(deadline=today, payment_method="cash", items=[line(qty=100)])
    assert "14.01.2030 о 18:00 за оплати протягом години" in (await text("O-0001"))["text"]
    # any bank transfer counts in working days
    await works.order(deadline=today, items=[line(qty=100)])
    assert "1 робочий день після оплати" in (await text("O-0002"))["text"]
    # retail, but the workshop needs three days for it: from Monday to Thursday
    await works.order(deadline=today, payment_method="cash", items=[line(qty=1800)])
    assert "3 робочі дні після оплати" in (await text("O-0003"))["text"]
    # after the payment — the exact time
    await works("PUT", "/orders/O-0003/status", {"status": "paid"})
    assert "17.01.2030 о 18:00" in (await text("O-0003"))["text"]


async def test_the_plan_goes_with_the_clock_and_the_states(works, clock):
    await works("PUT", "/work-ops", works.norms)
    await works.order(deadline="2030-01-14T16:00:00Z", items=[line(qty=200)])
    await pay(works, "O-0001")
    await tick()
    plan = lambda: works("GET", "/production/plan?from=2030-01-14&to=2030-01-15")  # noqa: E731
    p = await plan()
    assert times(p) == {"O-0001:print": ("14T10:00", "14T12:00"), "O-0001:cut": ("14T12:00", "14T13:00"), "O-0001:pack": ("14T13:00", "14T13:10")}
    b = p["plans"][0]
    assert (b["orders"][0]["readyAt"], b["orders"][0]["lateMin"], b["blocked"]) == ("2030-01-14T13:10", 0, [])
    first = next(x for x in b["people"] if x["id"] == works.people[0])
    assert first["days"]["2030-01-14"] == [{"start": "2030-01-14T10:00", "end": "2030-01-14T19:00"}]
    assert {m["name"] for m in b["machines"]} == {"Друк", "Різак"}

    # the print has begun and stays, whatever else comes
    clock.set(14, 11)
    await tick()
    assert times(await plan())["O-0001:print"] == ("14T10:00", "14T12:00")
    assert (await works("GET", "/orders/O-0001"))["executor_names"] == ["Перший Тестовий"]
    assert (await works("GET", f"/orders/count?participants=exec:{works.people[0]}")) == {"count": 1}
    assert (await works("GET", f"/orders/count?participants=exec:{works.people[1]}")) == {"count": 0}
    # nobody has marked the print and its time is over: it is ahead again
    clock.set(14, 14)
    await tick()
    assert times(await plan())["O-0001:print"] == ("14T14:00", "14T16:00")
    # printed: only the cut and the packing are left
    await works("PUT", "/orders/O-0001/status", {"status": "printed"})
    await tick()
    assert times(await plan())["O-0001:cut"] == ("14T14:00", "14T15:00")
    # ready earlier than planned: the worker is free, the time behind stays in the schedule
    clock.set(14, 14, 30)
    await works("PUT", "/orders/O-0001/status", {"status": "done"})
    await tick()
    p = await plan()
    assert times(p)["O-0001:cut"] == ("14T14:00", "14T14:30") and p["plans"][0]["orders"] == []
    clock.set(15, 10)
    await tick()
    assert times(await plan())["O-0001:cut"] == ("14T14:00", "14T14:30")
    assert (await works.no("GET", "/production/plan?from=2030-01-14&to=2031-01-14"))[0] == 422


async def test_order_taken_back_begins_again(works, clock):
    await works("PUT", "/work-ops", works.norms)
    works.steps = lambda sheets: [{"op": works.cut, "qty": sheets}]
    await works.order(items=[line(qty=200)])
    await pay(works, "O-0001")
    await tick()
    clock.set(14, 12)
    await works("PUT", "/orders/O-0001/status", {"status": "pending", "reason": "Помилка", "comment": "не той папір"})
    await tick()
    assert times(await works("GET", "/production/plan?from=2030-01-14")) == {}
    await works("PUT", "/orders/O-0001/status", {"status": "execution"})
    assert times(await works("GET", "/production/plan?from=2030-01-14"))["O-0001:cut"] == ("14T12:00", "14T13:00")


async def test_change_by_hand(api, boss, works, clock):
    await works("PUT", "/work-ops", works.norms)
    await works.order(items=[line(qty=100)])
    await pay(works, "O-0001")
    await tick()
    path = f"/production/tasks/O-0001%3A0%3A{works.cut.replace(':', '%3A').replace('/', '%2F')}"
    await works("PUT", path, {"employeeId": works.people[0], "start": "2030-01-14T15:00"}, 204)
    task = next(t for t in (await works("GET", "/production/plan?from=2030-01-14"))["plans"][0]["tasks"] if t["kind"] == "cut")
    assert (task["employeeId"], task["segments"][0]["start"], task["pinned"]) == (works.people[0], "2030-01-14T15:00", True)
    # a day off does not move the person, another branch does
    second = await works("PUT", "/branches/new", branch())
    other = person(name="Перший", email="Перший@test.example", branchId=works.home, extraBranchIds=[second["id"]], access={"enabled": False})
    await works("PUT", f"/employees/{works.people[0]}", {**other, "scheduleId": (await works("GET", "/employees"))["schedules"][0]["id"]})
    shift = f"/shifts/{works.people[0]}/2030-01-14"
    assert await works("PUT", shift, {"hours": {"start": "10:00", "end": "12:00"}}) == {"unpinned": 0}
    assert await works("PUT", shift, {"hours": {"start": "10:00", "end": "19:00", "branchId": second["id"]}}) == {"unpinned": 1}
    await works("PUT", shift, {})

    assert await works.no("PUT", "/production/tasks/O-0001:pack", {"employeeId": PRODUCT}) == (422, "Виберіть виконавця")
    assert (await works.no("PUT", "/production/tasks/O-0009:pack", {}))[0] == 404
    clock.set(14, 10, 30)
    assert await works.no("PUT", f"/production/tasks/O-0001:0:{works.print}", {}) == (409, "Операція вже почалася")


async def test_two_branches(works, clock):
    """The second branch has its own press; it brings an order in 24 hours."""
    await works("PUT", "/work-ops", works.norms)
    b2 = (await works("PUT", "/branches/new", branch(transferHours=24)))["id"]
    r = await works("POST", "/production/ready", {"items": [{"steps": works.steps(100), "dryHours": 0}], "branchId": b2})
    assert r["productionBranchId"] == works.home
    ready = {b["branchId"]: b for b in r["branches"]}
    # made on Monday, there on Tuesday
    assert ready[works.home]["readyAt"] == "2030-01-15T18:00" and ready[b2] == {"branchId": b2, "readyAt": None, "missing": ["4+0", "Різка"]}
    twin = await works("POST", "/equipment/items", machine(branchId=b2, options=[option(sides=1)]), 201)
    ops = await works("GET", f"/work-ops?branchId={b2}")
    assert {o["key"] for o in ops} == {f"eq:{twin['id']}/{twin['options'][0]['id']}", works.film, "pack"}
    # an order in work keeps the workshop on
    await works.order(production_branch_id=b2)
    code, why = await works.no("PUT", f"/branches/{b2}", branch(workshop=False))
    assert (code, why) == (409, "Цех не можна вимкнути: обладнання — 1, незавершені замовлення — 1")


async def test_settings(works):
    s = await works("GET", "/production/settings")
    assert (s["cutoff"], s["standardReady"], s["bufferMin"], s["useReserve"], s["branchId"]) == ("12:00", "18:00", 60, False, works.home)
    s = {**s, "standardReady": "17:00", "branch": {**s["branch"], "end": "18:00"}}
    assert await works("PUT", "/production/settings", s) == s == await works("GET", "/production/settings")
    assert await works.no("PUT", "/production/settings", {**s, "standardReady": "18:30"}) == (422, "Час готовності має бути в межах робочого дня")
    home = next(b for b in await works("GET", "/branches") if b["id"] == works.home)
    early = {**home, "address": "Тестова, 1", "hours": {**home["hours"], "end": "16:00"}}
    assert (await works.no("PUT", f"/branches/{works.home}", early))[1].startswith("Замовлення готові о 17:00")


async def test_who_sees_the_schedule(api, boss, works):
    _, manager = await staff_of(api, boss, "manager")
    _, worker = await staff_of(api, boss, "postpress")
    code = lambda h, m, p, b=None: api.request(m, p, json=b, headers=h)  # noqa: E731
    ready = {"items": [{"steps": [], "dryHours": 0}]}
    assert (await code(manager, "GET", "/production/plan")).status_code == 200
    assert (await code(manager, "POST", "/production/ready", ready)).status_code == 200
    assert (await code(worker, "GET", "/production/plan")).status_code == 200
    for h in (manager, worker):
        assert (await code(h, "PUT", "/work-ops", [])).status_code == 403
        # anybody may hand a work over, this one is not in the plan
        assert (await code(h, "PUT", "/production/tasks/O-1:pack", {})).status_code == 404
        assert (await code(h, "PUT", "/production/settings", {})).status_code == 403
    assert (await api.get("/production/plan")).status_code in (401, 403)
