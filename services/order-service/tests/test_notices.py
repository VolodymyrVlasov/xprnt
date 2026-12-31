"""The bell and «Потребують уваги» about money nobody knows the order of and about errors of layouts."""
from datetime import timedelta

from sqlalchemy import update

from src.models.bank import BankOperations
from src.services import chat_worker
from src.services.access import utcnow
from tests.conftest import staff_of
from tests.test_bank import both, feed, shop_db  # noqa: F401
from tests.test_orders import shop  # noqa: F401
from tests.test_designs import picture
from tests.test_prepress import LOW, calculator, sold, stored, work  # noqa: F401


async def bell(api, headers, kind) -> list[dict]:
    r = await api.get("/notifications", headers=headers)
    assert r.status_code == 200, r.text
    return [n for n in r.json()["items"] if n["type"] == kind]


async def attention(shop, kind) -> list[dict]:  # noqa: F811
    return [i for i in (await shop("GET", "/dashboard/attention"))["items"] if i["reason_kind"] == kind]


async def aged(api) -> None:
    async with api.sessions() as db:
        await db.execute(update(BankOperations).values(created_at=utcnow() - timedelta(minutes=2)))
        await db.commit()


async def test_an_unknown_payment(api, boss, shop, feed, both):  # noqa: F811
    both.income(777, "Переказ коштів", at=utcnow() - timedelta(hours=1))
    both.income(555, "Стара оплата", at=utcnow() - timedelta(days=4))
    await feed.sync()
    await aged(api)
    for _ in range(2):
        await chat_worker.ring_once(api.sessions)
    [n] = await bell(api, boss, "unknown_payment")
    assert n["title"].startswith("Нерозпізнана оплата — 777") and n["operationId"] and not n["read"]
    rows = await attention(shop, "payment")
    assert len(rows) == 2 and rows[0]["link"].startswith("/bank/")
    _, worker = await staff_of(api, boss, "prepress")
    assert await bell(api, worker, "unknown_payment") == []
    assert [i for i in (await api.get("/dashboard/attention", headers=worker)).json()["items"] if i["reason_kind"] == "payment"] == []

    # once it is not «new» any more the event is read
    async with api.sessions() as db:
        await db.execute(update(BankOperations).values(state="done"))
        await db.commit()
    await chat_worker.ring_once(api.sessions)
    assert (await bell(api, boss, "unknown_payment"))[0]["read"]
    assert await attention(shop, "payment") == []


async def test_an_error_of_a_layout(api, boss, shop):  # noqa: F811
    await shop.order(items=[sold(await stored(api, boss, data=picture("JPEG", size=LOW)))])
    await work(api)
    for _ in range(2):
        await chat_worker.ring_once(api.sessions)
    [n] = await bell(api, boss, "preflight")
    assert (n["title"], n["check"], n["read"]) == ("Помилка макета — O-0001, виріб 1", "O-0001-1", False)
    [row] = await attention(shop, "preflight")
    assert (row["link"], row["severity"]) == ("/preflight/O-0001-1", "error")

    await shop("POST", "/preflight/O-0001-1/approve", {"reason": "клієнт згоден"})
    await chat_worker.ring_once(api.sessions)
    assert (await bell(api, boss, "preflight"))[0]["read"]
    assert await attention(shop, "preflight") == []
