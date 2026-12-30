"""«Чати» and the bell over made-up channels (tests/services.py)."""
import json
import smtplib
from contextlib import asynccontextmanager
from datetime import timedelta

import pytest
from sqlalchemy import select, update

from src.dependencies import get_db
from src.main import app
from src.models.chat import ChatIdentities, ChatMessages, Chats, Notifications
from src.services import bell, chat_settings, chat_worker, mail, telegram
from src.services.access import utcnow
from tests.conftest import staff_of
from tests.services import BOT, BOX, PASS, made_up

sessions = asynccontextmanager(lambda: app.dependency_overrides[get_db]())
OPEN = {"days": [1, 2, 3, 4, 5, 6, 7], "start": "00:00", "end": "23:59"}


@pytest.fixture
def out(monkeypatch):
    chat_worker._failed.clear()
    return made_up(monkeypatch)


@pytest.fixture
def call(api, boss):
    async def ask(method: str, path: str, body=None, status: int = 200, headers=None):
        r = await api.request(method, path, json=body, headers=headers or boss)
        assert r.status_code == status, r.text
        return r.json() if r.content else None

    return ask


@pytest.fixture
async def on(call, out):
    """Both channels connected."""
    await call("POST", "/chats/channels/telegram/connect", {"account": "", "key": BOT})
    await call("POST", "/chats/channels/email/connect", {"account": BOX, "key": PASS})
    return out


async def read() -> None:
    assert await chat_worker.read_telegram(sessions, 0) is not None
    assert await chat_worker.read_mail(sessions) is not None


async def only(call) -> dict:
    items = (await call("GET", "/chats"))["items"]
    assert len(items) == 1, items
    return await call("GET", f"/chats/{items[0]['id']}")


async def contact(call, name="Олена Коваль", **points) -> dict:
    points = [{"kind": k, "value": v} for k, v in points.items()]
    return {"id": (await call("POST", "/clients", {"contact": {"name": name, "points": points}}, 201))["contactId"]}


async def test_connect(call, out):
    keys = "/chats/channels"
    await call("POST", f"{keys}/viber/connect", {"account": "x", "key": "x" * 20}, 409)
    await call("POST", f"{keys}/telegram/connect", {"account": "", "key": "short"}, 422)
    await call("POST", f"{keys}/telegram/connect", {"account": "", "key": BOT.replace("AA", "AB")}, 422)
    out.tg.webhook = "https://other.test"
    await call("POST", f"{keys}/telegram/connect", {"account": "", "key": BOT}, 409)
    out.tg.webhook = ""
    assert await chat_worker.read_telegram(sessions, 0) is None
    c = await call("POST", f"{keys}/telegram/connect", {"account": "", "key": BOT})
    assert c["account"] == "@shop_bot" and c["connected"] and c["enabled"]
    await call("POST", f"{keys}/email/connect", {"account": BOX, "key": "wrong"}, 422)
    await call("POST", f"{keys}/email/connect", {"account": "a@own.test", "key": PASS}, 422)
    c = await call("POST", f"{keys}/email/connect", {"account": BOX, "key": PASS})
    assert c["imap"] == "imap.gmail.com:993"
    s = await call("GET", "/chats/settings")
    assert BOT not in json.dumps(s) and [x["channel"] for x in s["channels"] if x["enabled"]] == ["telegram", "email"]
    assert not s["auto"]["on"]
    assert (await call("GET", "/chats/context"))["channels"] == ["telegram", "email"]
    assert {m["id"]: m["state"] for m in await call("GET", "/modules")}["telegram"] == "works"
    assert (await call("POST", "/modules/email/check"))["ok"]
    # the letters that were in the box stay there
    await read()
    assert (await call("GET", "/chats")) == {"items": [], "waiting": 0}
    await call("POST", f"{keys}/telegram/disconnect")
    assert await chat_worker.read_telegram(sessions, 0) is None


async def test_one_feed_of_a_client(call, on):
    person = await contact(call, telegram="@olena", email="olena@client.test")
    on.tg.write("Добрий день")
    on.box.write("Макет у листі", "Олена <Olena@client.test>", files=[("a.pdf", b"%PDF"), ("b.pdf", b"%PDF2")])
    await read()
    await read()
    c = await only(call)
    assert c["contactId"] == person["id"] and c["unread"] == 3 and c["waiting"] and not c["late"]
    assert [m["text"] for m in c["messages"]] == ["Добрий день", "Макет у листі", ""]
    file = c["messages"][1]["file"]
    assert file["name"] == "a.pdf" and file["url"]
    assert await call("GET", "/chats/unread") == {"clients": 3, "internal": 0}
    assert (await call("GET", "/chats/incoming"))[0]["title"] == "Олена Коваль"
    await call("POST", f"/chats/{c['id']}/read", status=204)
    assert (await call("GET", "/chats/unread"))["clients"] == 0
    # the answer goes to the same thread of letters
    c = await call("POST", f"/chats/{c['id']}/messages", {"channel": "email", "text": "Отримали"}, 201)
    assert c["messages"][-1]["author"] and not c["waiting"] and c["lastMine"]
    letter = on.box.sent[0]
    assert letter["Subject"] == "Re: Візитки" and letter["In-Reply-To"] == "<1@client.test>" and letter["To"] == "olena@client.test"
    c = await call("POST", f"/chats/{c['id']}/messages", {"channel": "telegram", "text": "І тут"}, 201)
    assert on.tg.sent == [{"chat_id": 77, "text": "І тут"}]
    assert (await call("GET", "/chats?q=макет"))["items"] or (await call("GET", "/chats?q=Макет"))["items"]
    assert (await call("GET", "/chats?tab=waiting"))["items"] == []
    assert (await call("GET", "/chats?channel=viber"))["items"] == []


async def test_failures_of_sending(call, on, monkeypatch):
    on.tg.write("Привіт")
    await read()
    c = await only(call)
    path = f"/chats/{c['id']}/messages"
    on.tg.next = [(403, "Forbidden: bot was blocked by the user")]
    r = await call("POST", path, {"channel": "telegram", "text": "1"}, 422)
    assert r["detail"] == "Клієнт заблокував бот" and len((await only(call))["messages"]) == 1
    # nobody knows whether it has gone: it is shown and never repeated
    on.tg.next = ["timeout"]
    c = await call("POST", path, {"channel": "telegram", "text": "2"}, 201)
    assert c["messages"][-1]["unknown"] and len(on.tg.sent) == 1
    await call("POST", path, {"channel": "telegram", "text": ""}, 422)
    await call("POST", path, {"channel": "email", "text": "x"}, 422)
    await call("POST", path, {"channel": "telegram", "text": "x", "file": {"name": "a", "size": 1}}, 422)
    # a mistake of the program is not hidden either
    async def broken(*a, **x):
        raise RuntimeError
    monkeypatch.setattr(telegram, "send", broken)
    with pytest.raises(RuntimeError):
        await call("POST", path, {"channel": "telegram", "text": "3"})
    assert (await only(call))["messages"][-1]["unknown"]


async def test_letters(call, on):
    p = await contact(call, "Іван Петренко", email="ivan@client.test")
    reach = {r["channel"]: r for r in await call("GET", f"/chats/reach?contactId={p['id']}")}
    assert reach["email"]["reply"]["mode"] == "free" and reach["telegram"]["reply"]["reason"] == "neverWrote"
    assert reach["viber"]["reply"]["reason"] == "channelOff"
    await call("POST", "/chats", {"contactId": p["id"], "channel": "telegram", "text": "x"}, 422)
    on.box.fail = smtplib.SMTPRecipientsRefused({})
    await call("POST", "/chats", {"contactId": p["id"], "channel": "email", "text": "x"}, 422)
    assert (await call("GET", "/chats"))["items"] == []
    on.box.fail = None
    await call("POST", "/chats", {"contactId": p["id"], "channel": "email", "text": "Перший лист"}, 201)
    # newsletters are not talks; a robot is heard only when we wrote to it
    on.box.write("Знижки", "Shop <news@shop.test>", List_Unsubscribe="<x>")
    on.box.write("Мене немає", "Іван <ivan@client.test>", Auto_Submitted="auto-replied")
    await read()
    c = await only(call)
    assert not c["waiting"] and c["messages"][-1]["text"] == "Мене немає"
    on.box.write("Так\n\nпн, 28 груд. 2026 р. о 12:00 Shop <shop@gmail.com> пише:\n> Перший лист\n> Дякуємо")
    on.box.write("", page="<div>Ще <b>одне</b><br>і все</div><blockquote>старе</blockquote>")
    # the server numbers the letters anew: nothing is lost, nothing comes twice
    await read()
    assert [m["text"] for m in (await only(call))["messages"]][-2:] == ["Так", "Ще одне\nі все"]
    on.box.validity = 2
    await read()
    on.box.write("Після")
    await read()
    assert (await only(call))["messages"][-1]["text"] == "Після" and len((await only(call))["messages"]) == 5


async def test_number_with_a_window(call, on):
    on.tg.queue.append({"update_id": 5, "business_connection": {"id": "conn", "is_enabled": True, "rights": {"can_reply": True}}})
    on.tg.write("Пишу на номер", number="conn", nick="")
    # the owner answers from the phone; our own messages come back too and are not written twice
    on.tg.write("З телефона", number="conn", nick="", **{"from": {"id": 1}})
    on.tg.write("Від бота", number="conn", nick="", **{"from": {"id": 1}, "sender_business_bot": {"id": 123456789}})
    await read()
    c = await only(call)
    assert [(m["direction"], m["text"]) for m in c["messages"]] == [("in", "Пишу на номер"), ("out", "З телефона")]
    assert not c["waiting"] and c["name"] == "Олена" and c["identities"][0]["reply"]["until"]
    await call("POST", f"/chats/{c['id']}/messages", {"channel": "telegram", "text": "Так"}, 201)
    assert on.tg.sent[0]["business_connection_id"] == "conn"
    async with sessions() as db:
        await db.execute(update(ChatIdentities).values(last_in_at=utcnow() - timedelta(hours=25)))
        await db.commit()
    assert (await only(call))["identities"][0]["reply"] == {"mode": "closed", "until": None, "reason": "expired"}
    await call("POST", f"/chats/{c['id']}/messages", {"channel": "telegram", "text": "Так"}, 422)
    # connected once more, and the person writes to the bot as well: one conversation
    on.tg.write("Знову", number="conn2", nick="")
    on.tg.write("/start", nick="")
    on.tg.write("", nick="", contact={"user_id": 77, "phone_number": "380671112233", "first_name": "О"})
    await read()
    c = await only(call)
    assert len(c["messages"]) == 6 and "+380671112233" in [i["address"] for i in c["identities"]]
    on.tg.queue.append({"update_id": on.tg._id(), "business_connection": {"id": "conn2", "is_enabled": False}})
    await read()
    assert "channelOff" in [i["reply"]["reason"] for i in (await only(call))["identities"]]


async def test_files_and_corrections(call, on, api, boss):
    on.tg.files["f1"] = b"PNG"
    on.tg.write(document={"file_id": "f1", "file_name": "макет.png", "mime_type": "image/png", "file_size": 3}, caption="Ось")
    on.tg.write(video={"file_id": "f2", "file_name": "v.mp4", "file_size": 30 * 1024 * 1024})
    m = on.tg.write("200 шт")
    late = on.tg.write("300 шт", kind="edited_message")
    late["message_id"] = m["message_id"]
    await read()
    c = await only(call)
    assert c["messages"][0]["file"]["preview"] and (await api.get(c["messages"][0]["file"]["url"].removeprefix("/api/v1"))).content == b"PNG"
    assert "більший за 20 МБ" in c["messages"][1]["text"] and c["messages"][2]["text"] == "300 шт"
    f = (await api.post("/chats/files", files={"file": ("r.pdf", b"%PDF")}, headers=boss)).json()
    c = await call("POST", f"/chats/{c['id']}/messages", {"channel": "telegram", "text": "Рахунок", "file": f}, 201)
    assert c["messages"][-1]["file"]["name"] == "r.pdf" and b"r.pdf" in on.tg.sent[0]["form"]


async def test_strange_message_does_not_stop_the_rest(call, on, monkeypatch):
    from src.services import chats

    on.tg.write("погане")
    on.tg.write("добре")
    real = chats.receive

    async def receive(db, x):
        if x.text == "погане":
            raise ValueError
        return await real(db, x)

    monkeypatch.setattr(chats, "receive", receive)
    for _ in range(3):
        await read()
    assert [m["text"] for m in (await only(call))["messages"]] == ["добре"]


async def test_link_join_unlink(call, on):
    person = await contact(call, phone="+380671112233")
    on.tg.write("Мій номер 067 111 22 33")
    on.box.write("Лист", "olena@client.test")
    await read()
    first, second = (await call("GET", "/chats"))["items"]
    tg = first if first["channel"] == "telegram" else second
    post = second if tg is first else first
    c = await call("GET", f"/chats/{tg['id']}")
    assert c["matches"] == [{"id": person["id"], "name": "Олена Коваль", "company": None, "phone": "+380671112233", "reason": "телефон у повідомленні"}]
    await call("POST", f"/chats/{tg['id']}/read", status=204)
    await call("POST", f"/chats/{tg['id']}/link", {"contactId": person["id"]})
    c = await call("POST", f"/chats/{post['id']}/link", {"contactId": person["id"]})
    assert c["id"] == tg["id"] and len(c["messages"]) == 2 and c["unread"] == 1 and c["waiting"]
    points = {p["kind"]: p["value"] for p in (await call("GET", f"/contacts/{person['id']}"))["points"]}
    assert points == {"phone": "+380671112233", "telegram": "@olena", "email": "olena@client.test"}
    apart = await call("POST", f"/chats/{c['id']}/unlink", {"channel": "email", "address": "olena@client.test"})
    assert apart["id"] != c["id"] and apart["contactId"] is None and [m["text"] for m in apart["messages"]] == ["Лист"] and apart["waiting"]
    new = await call("POST", f"/chats/{apart['id']}/link", {"contact": {"name": "Інша Людина", "phone": ""}})
    # contacts are merged: the conversations follow
    await call("POST", "/contacts/merge", {"keepId": person["id"], "mergeId": new["contactId"], "fields": []})
    assert len((await only(call))["messages"]) == 2


async def test_access(call, on, api, boss):
    manager, his = await staff_of(api, boss, "manager")
    _, worker = await staff_of(api, boss, "prepress")
    on.tg.write("Питання")
    await read()
    c = await only(call)
    assert (await call("GET", "/chats", headers=worker))["items"] == []
    await call("GET", f"/chats/{c['id']}", status=404, headers=worker)
    await call("GET", "/chats/settings", status=403, headers=his)
    s = await call("GET", "/chats/settings")
    s["access"]["manager"] = {"clients": "read", "scope": "own", "first": "clients"}
    await call("PUT", "/chats/settings", {"access": s["access"]})
    assert (await call("GET", "/chats", headers=his))["items"] == []
    await call("PATCH", f"/chats/{c['id']}", {"assigneeId": manager["id"]})
    assert len((await call("GET", "/chats?tab=mine", headers=his))["items"]) == 1
    await call("POST", f"/chats/{c['id']}/messages", {"channel": "telegram", "text": "x"}, 403, his)
    c = await call("PATCH", f"/chats/{c['id']}", {"settled": True})
    assert not c["waiting"]
    await call("PUT", "/chats/settings", {"slaMinutes": 0}, 422)


async def test_closed_hours(call, on, monkeypatch):
    on.tg.write("Вдень")
    await read()
    assert on.tg.sent == []
    await call("PUT", "/chats/settings", {"auto": {"on": True, "text": "Зачинено"}})
    monkeypatch.setattr(chat_settings, "is_open", lambda *_: False)
    from src.services import chats
    monkeypatch.setattr(chats, "is_open", lambda *_: False)
    for text in ("Ніч", "Ще ніч"):
        on.tg.write(text)
        await read()
    c = await only(call)
    assert [m["text"] for m in c["messages"]] == ["Вдень", "Ніч", "Зачинено", "Ще ніч"] and c["waiting"]


async def test_waiting_rings_once(call, on, monkeypatch, api, boss):
    async def hours(_):
        return OPEN
    from src.services import chats
    monkeypatch.setattr(chat_settings, "hours_of", hours)
    monkeypatch.setattr(chats, "hours_of", hours)
    on.tg.write("Агов")
    await read()
    async with sessions() as db:
        await db.execute(update(Chats).values(waiting_since=utcnow() - timedelta(minutes=40)))
        await db.commit()
    for _ in range(2):
        async with sessions() as db:
            await bell.waiting(db)
    n = await call("GET", "/notifications")
    assert n["total"] == n["unread"] == 1 and n["items"][0]["title"].startswith("Олена чекає відповіді") and n["items"][0]["chatId"]
    assert (await only(call))["late"]
    assert await call("PATCH", "/notifications/read", {"all": True}) == {"unread": 0}


async def test_silent_module_rings_until_it_answers(call, on):
    on.tg.queue = []
    real, on.tg.answer = on.tg.answer, None
    telegram_client = telegram.client
    import httpx

    def away(timeout=30):
        def no(r):
            raise httpx.ConnectError("x", request=r)
        return httpx.AsyncClient(transport=httpx.MockTransport(no))

    telegram.client = away
    try:
        assert await chat_worker.read_telegram(sessions, 0) is False
    finally:
        telegram.client, on.tg.answer = telegram_client, real
    await chat_worker.ring_once(sessions)
    assert (await call("GET", "/notifications"))["items"][0]["title"] == "Telegram не відповідає"
    await read()
    await chat_worker.ring_once(sessions)
    assert (await call("GET", "/notifications"))["unread"] == 0


async def test_rooms(call, api, boss):
    e, his = await staff_of(api, boss, "manager")
    assert [r["title"] for r in await call("GET", "/chats/internal")] == ["Загальний", "Цех"]
    await call("POST", "/chats/internal/all/messages", {"text": "Всім привіт, @Тест"}, 201)
    assert await call("GET", "/chats/unread", headers=his) == {"clients": 0, "internal": 1}
    n = await call("GET", "/notifications?tab=mentions", headers=his)
    assert n["mentions_unread"] == 1 and n["items"][0]["room"] == "all"
    await call("POST", "/chats/internal/all/read", status=204, headers=his)
    assert (await call("GET", "/notifications", headers=his))["unread"] == 0
    assert (await call("GET", "/chats/unread", headers=his))["internal"] == 0
    room = (await call("POST", "/chats/internal", {"memberIds": [e["id"]]}, 201))["id"]
    assert (await call("POST", "/chats/internal", {"memberIds": [e["id"]]}))["id"] == room
    _, worker = await staff_of(api, boss, "prepress")
    await call("GET", f"/chats/internal/{room}/messages", status=404, headers=worker)
    assert (await call("GET", f"/chats/internal/{room}/messages", headers=his))["title"]
    await call("POST", "/chats/internal", {"memberIds": []}, 422)


def test_long_text_is_cut_between_lines():
    text = "\n\n".join(["🖖" + "а" * 1500] * 5)
    parts = telegram.pieces(text)
    assert all(telegram._length(p) <= telegram.TEXT for p in parts) and "\n\n".join(parts) == text
    assert "".join(telegram.pieces("б" * 9000)) == "б" * 9000 and telegram.pieces("") == []


def test_quotes_are_cut():
    assert mail.fresh_text("Добре\r\n\r\nOn Mon, 1 Dec 2026, X wrote:\r\n> old") == "Добре"
    assert mail.fresh_text("> лише цитата") == "> лише цитата"
    assert mail.fresh_text("Ціна: 200 грн\nпошта a@b.test") == "Ціна: 200 грн\nпошта a@b.test"


def test_mentions():
    from types import SimpleNamespace as P

    a, b = P(id=1, name="Олена", lastname="Коваль"), P(id=2, name="Олена", lastname="Мороз")
    assert bell.mentions("@Олена Коваль, глянь", a, [a, b]) and not bell.mentions("@Олена Коваль, глянь", b, [a, b])
    assert bell.mentions("@Олена", b, [a, b]) and not bell.mentions("@Оленастя", a)
