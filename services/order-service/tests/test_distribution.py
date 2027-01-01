"""«Розподіл коштів»: the counting of the specification, saving, obligations, the group of Telegram."""
import copy
import json
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import pytest

from src.dependencies import get_db
from src.main import app
from src.services import chat_worker
from src.services.distribution import calculate
from tests.conftest import staff_of
from tests.services import BOT, made_up

CASES = {c["name"]: c for c in json.loads((Path(__file__).parent / "data" / "distribution_vectors.json").read_text())}
sessions = asynccontextmanager(lambda: app.dependency_overrides[get_db]())


def case(name: str) -> dict:
    return copy.deepcopy(CASES[name]["input"])


@pytest.mark.parametrize("c", CASES.values(), ids=CASES)
def test_counted_as_in_the_panel(c):
    """admin-v2 features/distribution/calc.test.ts reads the same file."""
    assert calculate(c["input"]) == c["result"]


@pytest.mark.parametrize("c", [c for c in CASES.values() if not c["result"]["errors"]], ids=lambda c: c["name"])
def test_nothing_is_lost(c):
    r, kop = c["result"], lambda x: round(x * 100)
    rows = [*r["payouts"], *r["payments"]]
    assert sum(kop(x["amount"]) for x in rows) + kop(r["rest"]) == kop(r["total"])
    assert all(x["amount"] >= 0 for x in r["left"]) and not any(x["missing"] for x in rows)
    for x in rows:
        assert sum(kop(s["amount"]) for s in x["sources"]) == kop(x["amount"])
    for t in r["transfers"]:
        assert sum(kop(x["amount"]) for x in t["lines"]) == kop(t["amount"])


def brief(r: dict) -> tuple:
    return (r["total"], r["free"], [p["amount"] for p in r["payouts"]], r["rest"],
            [(t["from"], t["to"], t["amount"]) for t in r["transfers"]], [(t["from"], t["to"], t["amount"]) for t in r["internal"]], not r["errors"])


def test_cases_of_the_specification():
    assert brief(calculate(case("Кейс 1"))) == (94000, 26175, [15500, 10000], 675, [("B", "A", 43700)], [("B2", "B1", 2000)], True)
    assert brief(calculate(case("Кейс 2"))) == (95000, 27675, [16500, 11000], 175, [("B", "A", 58700)], [], True)
    r = calculate(case("Кейс 3"))
    assert brief(r) == (120300, 51105, [22000, 15000], 0, [("B", "A", 29270)], [], True)
    assert (r["payments"][-1]["amount"], r["payments"][-1]["remaining"]) == (14105, 35895)
    r = calculate(case("Кейс 4"))
    assert (r["total"], r["fixed"], r["deficit"], [p["amount"] for p in r["payouts"]]) == (61000, 66700, 5700, [0, 0])
    assert r["errors"] == ["Не вистачає: 5\u00a0700\u00a0₴"] and r["reserve"] == {"amount": 5800, "covers": True}
    r = calculate(case("Кейс 4, зарплати по 10000"))
    assert r["fixed"] == 60700 and brief(r) == (61000, 300, [0, 0], 300, [("B", "A", 48700)], [], True)


def test_paid_reserve_and_wrong_accounts():
    d = case("Кейс 1")
    d["payments"][4] |= {"paid": True}
    r = calculate(d)
    # already paid from A2: the sums are the same, the money is gone from that account
    assert brief(r) == brief(calculate(case("Кейс 1")))
    assert r["after"]["A_reserve"] == 19000
    d["payments"][4] |= {"amount": 30000}
    assert calculate(d)["minus"] == ["A2"]
    d["payments"][4] |= {"accountId": "B1", "amount": 1200}
    assert "не підходить платнику" in calculate(d)["errors"][0]
    d["payments"][4] |= {"accountId": None}
    assert "з якого рахунку оплачено" in calculate(d)["errors"][0]


@pytest.fixture
def call(api, boss):
    async def ask(method: str, path: str, body=None, status: int = 200, headers=None):
        r = await api.request(method, f"/finance{path}", json=body, headers=headers or boss)
        assert r.status_code == status, r.text
        return r.json() if r.content else None

    return ask


async def test_only_the_admin(api, call, boss):
    _, manager = await staff_of(api, boss, "manager")
    for path in ("/setup", "/obligations", "/distributions", "/distributions/latest", "/chats"):
        await call("GET", path, status=403, headers=manager)
    await call("PUT", f"/distributions/{uuid.uuid4()}", {"version": 0, "input": case("Кейс 1")}, 403, manager)


async def test_setup(call):
    assert (await call("GET", "/setup")) == {"partners": [], "payees": [], "step": 500, "defaultPayerId": None, "chatId": ""}
    partner = lambda i, share: {"id": i, "name": f"Партнер {i}", "share": share, "accounts": [{"id": f"{i}1", "name": "Моно", "inTotal": True, "isReserve": False}]}  # noqa: E731
    good = {"partners": [partner("A", 60), partner("B", 40)], "payees": [{"id": "x", "name": "Оренда", "type": "counterparty", "payerId": "A"}], "step": 500, "defaultPayerId": "A", "chatId": ""}
    assert await call("PUT", "/setup", good) == good == await call("GET", "/setup")
    await call("PUT", "/setup", good | {"partners": [partner("A", 60), partner("B", 30)]}, 422)
    await call("PUT", "/setup", good | {"defaultPayerId": "C"}, 422)
    await call("PUT", "/setup", good | {"partners": [partner("A", 60), partner("A", 40)]}, 422)


async def test_history(call):
    assert await call("GET", "/distributions/latest") is None
    one, two, body = uuid.uuid4(), uuid.uuid4(), {"version": 0, "input": case("Кейс 1")}
    d = await call("PUT", f"/distributions/{one}", body)
    assert d["version"] == 1 and brief(d["result"]) == brief(CASES["Кейс 1"]["result"])
    # the same request once more is not a second distribution
    assert (await call("PUT", f"/distributions/{one}", body))["version"] == 1
    # not enough money: not saved
    r = await call("PUT", f"/distributions/{two}", {"version": 0, "input": case("Кейс 4")}, 422)
    assert r["detail"] == "Не вистачає: 5\u00a0700\u00a0₴"
    next_week = case("Кейс 2") | {"date": "2027-01-09"}
    await call("PUT", f"/distributions/{two}", {"version": 0, "input": next_week})
    page = await call("GET", "/distributions?limit=1")
    assert page["total"] == 2 and page["next_cursor"] == "1"
    row = page["items"][0]
    assert (row["date"], row["total"], row["payments"], row["payouts"], row["rest"]) == ("2027-01-09", 95000, 67325, 27500, 175)
    assert row["transfers"] == [{"from": "Партнер Б", "to": "Партнер А", "amount": 58700}]
    assert (await call("GET", "/distributions/latest"))["id"] == str(two)
    # opened in two windows
    assert (await call("PUT", f"/distributions/{two}", {"version": 1, "input": next_week | {"step": 100}}))["version"] == 2
    await call("PUT", f"/distributions/{two}", {"version": 1, "input": next_week}, 409)
    await call("DELETE", f"/distributions/{two}", status=204)
    await call("PUT", f"/distributions/{two}", {"version": 2, "input": next_week}, 404)
    assert (await call("GET", "/distributions/latest"))["id"] == str(one)


def obligation(**x) -> dict:
    goal = {"kind": "debt", "sum": 50000, "done": 0, "count": 24, "made": 4}
    return {"title": "Кредит", "category": "loan", "payeeId": None, "payerId": "B", "accountId": None, "targetAccountId": None, "amount": 4000,
            "period": "week", "start": "2027-01-04", "goal": goal, "canSkip": False, "canReduce": True, "active": True, "note": "", **x}


async def test_obligation_knows_its_last_payment(call):
    key = uuid.uuid4()
    assert (await call("PUT", f"/obligations/{key}", obligation()))["last"] is None
    await call("PUT", f"/obligations/{uuid.uuid4()}", obligation(goal=obligation()["goal"] | {"done": 60000}), 422)
    d = case("Кейс 1")
    loan = {"n": 5, "total": 24, "principal": 50000, "remaining": 50000}
    d["payments"][-2] |= {"obligationId": str(key), "due": "2027-01-04", "loan": loan}
    saved = uuid.uuid4()
    await call("PUT", f"/distributions/{saved}", {"version": 0, "input": d})
    [o] = await call("GET", "/obligations")
    assert o["last"] == {"date": "2027-01-02", "due": "2027-01-04", "amount": 4000, "loan": loan, "remaining": 46000}
    # without the distribution it is as it was
    await call("DELETE", f"/distributions/{saved}", status=204)
    assert (await call("GET", "/obligations"))[0]["last"] is None
    await call("DELETE", f"/obligations/{key}", status=204)
    assert await call("GET", "/obligations") == []


async def test_to_the_group(api, boss, call, monkeypatch):
    chat_worker._failed.clear()
    tg = made_up(monkeypatch).tg
    d = f"/distributions/{uuid.uuid4()}"
    await call("PUT", d, {"version": 0, "input": case("Кейс 1")})
    await call("POST", f"{d}/send", {"text": "звіт"}, 409)
    await api.post("/chats/channels/telegram/connect", json={"account": "", "key": BOT}, headers=boss)

    def group(title: str, **x) -> None:
        tg.write("", **x)["chat"] = {"id": -100500, "type": "supergroup", "title": title}

    group("Фінанси")
    assert await chat_worker.read_telegram(sessions, 0)
    assert await call("GET", "/chats") == {"connected": True, "groups": [{"id": "-100500", "name": "Фінанси"}]}
    setup = await call("GET", "/setup")
    await call("PUT", "/setup", setup | {"chatId": "-100500"})
    assert (await call("POST", f"{d}/send", {"text": "звіт"}))["sentAt"]
    assert tg.sent == [{"chat_id": -100500, "text": "звіт"}]
    tg.next = ["timeout", (403, "Forbidden: bot was kicked from the supergroup chat")]
    assert "перевірте в чаті" in (await call("POST", f"{d}/send", {"text": "звіт"}, 502))["detail"]
    await call("POST", f"{d}/send", {"text": "звіт"}, 409)
    # the bot has left the group; the talks with clients do not see the group at all
    group("Фінанси", left_chat_member={"id": int(BOT.split(":")[0])})
    assert await chat_worker.read_telegram(sessions, 0)
    assert (await call("GET", "/chats"))["groups"] == []
    assert (await api.get("/chats", headers=boss)).json()["items"] == []
