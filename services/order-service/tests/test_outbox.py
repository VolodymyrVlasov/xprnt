"""Messages to clients about an order: by hand, by themselves after 30 seconds, and offers to print."""
import asyncio
import json
import os
from contextlib import asynccontextmanager
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import update

from src.dependencies import get_db
from src.main import app
from src.models.chat import Outbox
from src.services import chat_worker, outbox, panel
from src.services.access import utcnow
from tests.conftest import staff_of
from tests.services import BOT, BOX, PASS, made_up
from tests.test_orders import Shop, calculator, shop  # noqa: F401

sessions = asynccontextmanager(lambda: app.dependency_overrides[get_db]())
KEY = "sms-key-1234567890"


@pytest.fixture
async def out(monkeypatch, shop):  # noqa: F811
    x = made_up(monkeypatch)
    x.sms, x.code = [], (0, "OK")

    async def post(self, path, body):
        if path.endswith("send.json"):
            x.sms.append(body)
            if isinstance(x.code, Exception):
                raise x.code
        return {"response_code": x.code[0], "response_status": x.code[1]} if isinstance(x.code, tuple) else {"response_code": 0}

    monkeypatch.setattr("src.services.sms.TurboSMSService._post", post)

    async def day(_):
        return x.night
    x.night = False
    monkeypatch.setattr(outbox, "_quiet", day)
    return x


async def write(shop, out, text="Добрий день") -> None:  # noqa: F811
    """The client writes to the bot, and the manager links them to the card."""
    await shop("POST", "/chats/channels/telegram/connect", {"account": "", "key": BOT}, 200)
    out.tg.write(text)
    await chat_worker.read_telegram(sessions, 0)
    c = (await shop("GET", "/chats"))["items"][0]
    await shop("POST", f"/chats/{c['id']}/link", {"contactId": shop.contact})


async def tick(late: bool = False) -> None:
    if late:
        async with sessions() as db:
            await db.execute(update(Outbox).where(Outbox.state == "count").values(at=utcnow() - timedelta(seconds=1)))
            await db.commit()
    await outbox.run_once(sessions)


async def queue(shop) -> dict:  # noqa: F811
    return {x["event"]: x for x in await shop("GET", "/outbox")}


async def said(shop, n="O-0001") -> list[str]:  # noqa: F811
    return [e["text"] for e in (await shop("GET", f"/orders/{n}/history"))["events"] if e["group"] == "comments"]


async def paid(shop) -> str:  # noqa: F811
    o = await shop.order()
    await shop("POST", f"/orders/{o['number']}/payments", {"method": "bank", "amount": float(o["total_price"]), "reason": "перевірка"}, 201)
    return o["number"]


async def test_nothing_goes_until_a_channel_is_on(shop, out):  # noqa: F811
    # SMS is on for the codes of the sign-in only
    await shop("PUT", "/modules/sms/key", {"key": KEY, "name": "XPRNT"})
    n = await paid(shop)
    await tick()
    assert set(await queue(shop)) == {"invoice"} and await said(shop) == [] and out.sms == []
    m = await shop("GET", f"/orders/{n}/confirmation")
    assert m["channels"] == [{"channel": "sms", "address": "+380671112233"}] and m["channel"] == "sms"


async def test_sms_saved_before_sending_existed(shop, out):  # noqa: F811
    async with sessions() as db:
        await panel._save(db, "messages", {**panel.DEFAULT["messages"], "first": "sms", "spare": "sms"})
        s = await panel.message_settings(db)
        assert (s.first, s.spare) == ("last", "email")
        await panel.save_messages(db, s.model_copy(update={"spare": "sms"}))
        assert (await panel.message_settings(db)).spare == "sms"
    await shop("PUT", "/modules/sms/key", {"key": KEY, "name": "XPRNT"})
    await paid(shop)
    await tick()
    await tick(late=True)
    assert out.sms[0]["recipients"] == ["380671112233"] and "O-0001" in out.sms[0]["sms"]["text"] and out.sms[0]["sequence_id"]
    assert await said(shop) == ["Клієнту надіслано повідомлення «Оплату отримано» · SMS"]
    assert (await shop("GET", "/chats"))["items"] == []


async def test_thirty_seconds(shop, out):  # noqa: F811
    await write(shop, out)
    n = await paid(shop)
    await tick()
    x = (await queue(shop))["paid"]
    assert x["state"] == "count" and 25_000 < x["left"] <= 30_000 and x["channel"] == "telegram" and n in x["text"]
    await tick()
    assert out.tg.sent == []
    await tick(late=True)
    assert len(out.tg.sent) == 1 and n in out.tg.sent[0]["text"] and (await queue(shop))["paid"]["state"] == "sent"
    assert await said(shop) == ["Клієнту надіслано повідомлення «Оплату отримано» · Telegram"]
    c = await shop("GET", f"/chats/{(await shop('GET', '/chats'))['items'][0]['id']}")
    # the program has not answered the question of the client
    assert c["messages"][-1]["auto"] and c["messages"][-1]["orderNumber"] == n and c["waiting"]
    assert (await shop("POST", "/outbox", {"ids": [x["id"]], "action": "cancel"}))["late"] == [n]


async def address(shop) -> None:  # noqa: F811
    b = (await shop("GET", "/branches"))[0]
    await shop("PUT", f"/branches/{b['id']}", {**b, "city": "Київ", "address": "Тестова, 1"})


async def test_cancel_pause_send(shop, out, api, boss):  # noqa: F811
    await write(shop, out)
    await address(shop)
    n = await paid(shop)
    await tick()
    x = (await queue(shop))["paid"]
    _, his = await staff_of(api, boss, "manager")
    him = Shop(api, his)
    assert await him("GET", "/outbox") == []
    await him("POST", "/outbox", {"ids": [x["id"]], "action": "cancel"})
    r = await shop("POST", "/outbox", {"ids": [x["id"]], "action": "pause"})
    assert next(i for i in r["items"] if i["event"] == "paid")["state"] == "paused" and r["late"] == []
    await tick(late=True)
    assert out.tg.sent == []
    await shop("POST", "/outbox", {"ids": [x["id"]], "action": "send"})
    assert len(out.tg.sent) == 1
    # another state: another message, and it is canceled
    await shop("PUT", f"/orders/{n}/status", {"status": "done"})
    await tick()
    q = await queue(shop)
    assert q["readyPickup"]["state"] == "count" and q["waybill"]["state"] == "print"
    await shop("POST", "/outbox", {"ids": [q["readyPickup"]["id"], q["waybill"]["id"]], "action": "cancel"})
    await tick(late=True)
    assert len(out.tg.sent) == 1 and "waybill" not in await queue(shop)
    assert (await said(shop))[-1] == "Повідомлення клієнту скасовано: «Готове, самовивіз» · Telegram"


async def test_order_moved_back(shop, out):  # noqa: F811
    await write(shop, out)
    n = await paid(shop)
    await shop("PUT", f"/orders/{n}/status", {"status": "done"})
    await tick()
    # the branch has no address yet: a message with a hole does not go
    assert (await said(shop))[-1] == "Повідомлення «Готове, самовивіз» не надіслано: немає значення {address}"
    await address(shop)
    n = await paid(shop)
    await shop("PUT", f"/orders/{n}/status", {"status": "done"})
    await tick()
    await shop("PUT", f"/orders/{n}/status", {"status": "execution", "reason": "Помилка", "comment": "помилка стану"})
    await tick(late=True)
    assert out.tg.sent == [] or "готове" not in out.tg.sent[-1]["text"]
    assert "Повідомлення «Готове, самовивіз» не надіслано: стан змінено" in await said(shop, n)
    assert [x["order"] for x in await shop("GET", "/outbox") if x["event"] == "waybill"] == ["O-0001"]


async def test_night_and_failures(shop, out):  # noqa: F811
    await write(shop, out)
    out.night = True
    await paid(shop)
    await tick()
    assert (await queue(shop))["paid"]["state"] == "morning" and "чекає до 09:00" in (await said(shop))[0]
    out.night = False
    out.tg.next = [(403, "Forbidden: bot was blocked by the user")]
    await tick()
    assert (await said(shop))[-1] == "Повідомлення «Оплату отримано» не надіслано: Клієнт заблокував бот" and "paid" not in await queue(shop)
    # nobody knows whether it has gone: never twice
    n = await paid(shop)
    out.tg.next = ["timeout"]
    await tick()
    await tick(late=True)
    await tick(late=True)
    assert len(out.tg.sent) == 1 and (await said(shop, n))[-1].startswith("Невідомо, чи дійшло")
    # the server went down while sending
    n = await paid(shop)
    async with sessions() as db:
        await db.execute(update(Outbox).where(Outbox.state == "new").values(state="sending", channel="telegram", at=utcnow() - timedelta(minutes=11)))
        await db.commit()
    await tick()
    assert len(out.tg.sent) == 1 and (await said(shop, n))[-1].startswith("Невідомо, чи дійшло")


async def test_client_without_a_channel(shop, out):  # noqa: F811
    await shop("POST", "/chats/channels/telegram/connect", {"account": "", "key": BOT}, 200)
    await paid(shop)
    await tick()
    assert await said(shop) == ["Повідомлення «Оплату отримано» не надіслано: у клієнта немає каналу звʼязку"]


@pytest.mark.skipif(not os.getenv("TEST_DB_URL"), reason="SQLite of the tests has no locks")
async def test_two_workers_send_once(shop, out):  # noqa: F811
    await write(shop, out)
    await paid(shop)
    await tick()
    async with sessions() as db:
        await db.execute(update(Outbox).where(Outbox.state == "count").values(at=utcnow() - timedelta(seconds=1)))
        await db.commit()
    first = await asyncio.gather(*(outbox.run_once(sessions) for _ in range(3)), return_exceptions=True)
    assert len(out.tg.sent) == 1, first


async def test_by_hand(shop, out):  # noqa: F811
    c = await shop("GET", f"/contacts/{shop.contact}")
    await shop("PUT", f"/contacts/{shop.contact}", {"points": [*c["points"], {"kind": "email", "value": "a@client.test"}]})
    await shop("POST", "/chats/channels/email/connect", {"account": BOX, "key": PASS})
    n = (await shop.order())["number"]
    m = await shop("GET", f"/orders/{n}/confirmation")
    assert m["channel"] == "email" and m["sent"] is None
    assert (await shop.no("POST", f"/orders/{n}/confirmation", {"channel": "email", "text": "{ready}"}))[0] == 422
    assert (await shop.no("POST", f"/orders/{n}/confirmation", {"channel": "telegram", "text": "x"}))[0] == 422
    assert await shop("POST", f"/orders/{n}/confirmation", {"channel": "email", "text": m["text"]}, 201) == {"sent": True}
    assert out.box.sent[0]["Subject"] == f"Замовлення {n}" and out.box.sent[0]["To"] == "a@client.test"
    m = await shop("GET", f"/orders/{n}/confirmation")
    assert m["sent"]["channel"] == "email" and not m["changed"]
    await shop("PUT", f"/orders/{n}", {"payment_method": "cash"})
    assert (await shop("GET", f"/orders/{n}/confirmation"))["changed"]
    await shop("POST", f"/orders/{n}/notify", {"channel": "email", "text": "Готово"})
    assert (await said(shop, n)) == ["Замовлення надіслано клієнту · E-mail", "Клієнту надіслано повідомлення · E-mail"]
    row = (await shop("GET", "/chats"))["items"][0]
    assert row["lastText"] == "Готово" and row["unread"] == 0
    assert (await shop("GET", f"/chats/{row['id']}"))["messages"][0]["confirm"]


async def test_sms_by_hand(shop, out):  # noqa: F811
    await shop("PUT", "/modules/sms/key", {"key": KEY, "name": "XPRNT"})
    n = (await shop.order())["number"]
    send = lambda text: {"channel": "sms", "text": text}  # noqa: E731
    assert (await shop.no("POST", f"/orders/{n}/notify", send("а" * 700)))[0] == 422
    out.code = (203, "REQUIRED_CREDITS")
    assert "TurboSMS" in (await shop.no("POST", f"/orders/{n}/notify", send("Готово")))[1]
    out.code, out.sms = httpx.ReadTimeout("x"), []
    await shop("POST", f"/orders/{n}/notify", send("Готово"))
    # asked twice with one key: the service sends it once
    assert len(out.sms) == 2 and len({json.dumps(x) for x in out.sms}) == 1
    assert (await said(shop, n))[-1].endswith("невідомо, чи дійшло до клієнта")


async def test_offer_is_gone_when_printed(shop, out):  # noqa: F811
    n = (await shop.order())["number"]
    assert (await queue(shop))["invoice"]["state"] == "print"
    f = [{"kind": "invoice", "ref": n, "number": n, "date": "2026-12-30", "companyId": shop.company}]
    await shop("POST", "/print-forms/issued", f, 204)
    assert await queue(shop) == {}
