"""«Довідка»: «Процеси», «Без відповіді» and «Запитати» with a fake model."""
import anthropic
import httpx
import pytest

from src.services import help as helps
from src.services import help_bot, modules
from tests.conftest import staff_of


@pytest.fixture
def bot(monkeypatch):
    """The model: `bot.reply` is what it says, `bot.asked` what it was given."""

    class Bot:
        reply = help_bot.Reply(kind="none", lines=[], steps=False, sources=[])
        asked: list = []

    Bot.asked = []

    async def ask(*args):
        Bot.asked.append(args)
        if isinstance(Bot.reply, Exception):
            raise Bot.reply
        return Bot.reply

    async def fine(*_):
        return None

    monkeypatch.setattr(help_bot, "ask", ask)
    monkeypatch.setattr(modules.connections, "claude", fine)
    return Bot


async def connect(api, boss):
    r = await api.put("/modules/ai/key", json={"key": "sk-ant-test-key"}, headers=boss)
    assert r.status_code == 200, r.text


def source(key="Cash", i=0):
    return help_bot.ReplySource(key=key, h=helps.TOPICS[key]["sections"][i]["h"])


async def test_off_without_a_key(api, boss, bot):
    r = await api.post("/help/ask", json={"question": "Як прийняти оплату?", "page": "Cash"}, headers=boss)
    assert r.status_code == 409 and not bot.asked


async def test_answer_with_its_source(api, boss, bot):
    await connect(api, boss)
    assert "ai.help" in (await api.get("/modules/active")).json()
    bot.reply = help_bot.Reply(kind="answer", lines=["Відкрийте «Касу»."], steps=True, sources=[source(), source(), help_bot.ReplySource(key="Cash", h="вигадане")])
    _, printer = await staff_of(api, boss, "prepress")
    r = await api.post("/help/ask", json={"question": "Як прийняти оплату?", "page": "Cash"}, headers=printer)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["kind"] == "answer" and body["steps"] and body["sources"] == [{"key": "Cash", "title": "Каса", "h": source().h}]
    key, model, corpus, question, page, role = bot.asked[0]
    assert (key, model, page, role) == ("sk-ant-test-key", "haiku", "Каса", "Друкар")
    # the texts of the program and the published processes, never a draft
    assert "Правила оплати" in corpus and "[Sc-client]" in corpus and "Брак і скарга" not in corpus


async def test_no_answer_goes_to_the_admin(api, boss, bot):
    await connect(api, boss)
    _, manager = await staff_of(api, boss, "manager")
    ask = {"question": "Чи даємо знижку?", "page": "Order-New"}
    assert (await api.post("/help/ask", json=ask, headers=manager)).json()["kind"] == "none"
    # an answer without a source of the help is a guess
    bot.reply = help_bot.Reply(kind="answer", lines=["Так"], steps=False, sources=[])
    assert (await api.post("/help/ask", json={**ask, "question": "чи даємо знижку"}, headers=manager)).json()["kind"] == "none"
    assert (await api.get("/help/questions", headers=manager)).status_code == 403
    [q] = (await api.get("/help/questions", headers=boss)).json()
    assert (q["count"], q["author"], q["page"]) == (2, "Менеджер", helps.TOPICS["Order-New"]["title"])
    # a new process closes the question and is read by the bot
    new = {"title": "Знижки", "sections": [{"h": "Постійним", "items": ["5 %"]}], "published": True, "questionId": q["id"]}
    p = await api.post("/help/processes", json=new, headers=boss)
    assert p.status_code == 201, p.text
    assert (await api.get("/help/questions", headers=boss)).json() == []
    bot.reply = help_bot.Reply(kind="answer", lines=["5 %"], steps=False, sources=[help_bot.ReplySource(key=f"p-{p.json()['id']}", h="Постійним")])
    assert (await api.post("/help/ask", json=ask, headers=manager)).json()["sources"][0]["title"] == "Знижки"


async def test_data_and_failures(api, boss, bot):
    await connect(api, boss)
    ask = {"question": "Скільки винен клієнт?", "page": "no such page"}
    bot.reply = help_bot.Reply(kind="data", lines=[], steps=False, sources=[])
    assert (await api.post("/help/ask", json=ask, headers=boss)).json()["kind"] == "data"
    assert (await api.get("/help/questions", headers=boss)).json() == []
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    bot.reply = anthropic.APIConnectionError(request=request)
    r = await api.post("/help/ask", json=ask, headers=boss)
    assert r.status_code == 502 and "не відповідає" in r.json()["detail"]
    bot.reply = anthropic.AuthenticationError("no", response=httpx.Response(401, request=request), body=None)
    assert "ключ" in (await api.post("/help/ask", json=ask, headers=boss)).json()["detail"]
    bot.reply = None
    assert (await api.post("/help/ask", json=ask, headers=boss)).status_code == 502


async def test_processes(api, boss):
    _, manager = await staff_of(api, boss, "manager")
    published = (await api.get("/help/processes", headers=manager)).json()
    all_of_them = (await api.get("/help/processes", headers=boss)).json()
    assert len(all_of_them) > len(published) > 0 and all(p["published"] for p in published)
    body = {"title": "Нове", "sections": [{"h": "А", "items": ["б", " "]}, {"h": "", "items": []}], "published": False}
    assert (await api.post("/help/processes", json=body, headers=manager)).status_code == 403
    new = (await api.post("/help/processes", json=body, headers=boss)).json()
    assert new["sections"] == [{"h": "А", "items": ["б"]}]
    r = await api.put(f"/help/processes/{new['id']}", json={**body, "title": "Інше"}, headers=boss)
    assert r.json()["title"] == "Інше"
    assert (await api.put("/help/processes/none", json=body, headers=boss)).status_code == 404
    assert (await api.post("/help/processes", json={**body, "title": " "}, headers=boss)).status_code == 422
    assert (await api.delete(f"/help/processes/{new['id']}", headers=boss)).status_code == 204
    assert len((await api.get("/help/processes", headers=boss)).json()) == len(all_of_them)
