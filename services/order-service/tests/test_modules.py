"""«Модулі», the sign-in through them, «Друк», «Повідомлення», «Знижки». The services outside are answered here."""
import json
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import select

from src.config import settings
from src.dependencies import get_db
from src.main import app
from src.models.module import FilePrograms, ModuleKeys
from src.services import vault
from src.services.otp import OTPService
from tests.conftest import branch, person, staff_of

KEY = "test-key-1234567890"
MANIFEST = {"name": "Растр", "version": "0.3", "place": "image", "params": [
    {"key": "step", "label": "Крок", "type": "number", "unit": "мм", "min": 1, "max": 10, "default": 3},
    {"key": "shape", "label": "Форма", "type": "select", "options": [{"value": "circle", "label": "Круг"}], "default": "circle"}]}


@pytest.fixture
def outside(monkeypatch):
    """What the services answer; `asked` — every request that has left the server."""
    asked: list[httpx.Request] = []
    state = {"sms": 0, "google": "invalid_grant", "edo": 200, "claude": 200, "manifest": MANIFEST, "verified": True}

    def answer(r: httpx.Request) -> httpx.Response:
        asked.append(r)
        if r.url.host == "api.turbosms.ua":
            return httpx.Response(200, json={"response_code": state["sms"], "response_status": "X", "response_result": None})
        if r.url.host == "oauth2.googleapis.com":
            if b"code=good" in r.content:
                return httpx.Response(200, json={"access_token": "t"})
            return httpx.Response(400, json={"error": state["google"]})
        if r.url.host == "www.googleapis.com":
            return httpx.Response(200, json={"sub": "1234567890", "email": state["email"], "email_verified": state["verified"]})
        if r.url.host == "vchasno.ua":
            return httpx.Response(state["edo"])
        if r.url.host == "api.anthropic.com":
            return httpx.Response(state["claude"], json={"data": []})
        if r.url.host == "192.168.1.20" and r.url.path == "/manifest":
            return httpx.Response(200, json=state["manifest"]) if state["manifest"] else httpx.Response(500)
        raise httpx.ConnectError("no", request=r)

    real = httpx.AsyncClient

    def client(**x):
        return real(**({"transport": httpx.MockTransport(answer)} | x))

    monkeypatch.setattr(httpx, "AsyncClient", client)
    return SimpleNamespace(state=state, asked=asked)


@pytest.fixture
def call(api, boss):
    async def ask(method: str, path: str, body=None, status: int = 200, headers=None):
        r = await api.request(method, path, json=body, headers=boss if headers is None else headers)
        assert r.status_code == status, r.text
        return r.json() if r.content else None

    return ask


async def state_of(call, i: str) -> str:
    return next(m["state"] for m in await call("GET", "/modules") if m["id"] == i)


async def rows(model) -> list:
    async for db in app.dependency_overrides[get_db]():
        found = list((await db.execute(select(model))).scalars())
    return found


async def test_only_the_admin(api, boss, call):
    _, his = await staff_of(api, boss, "manager")
    for method, path in (("GET", "/modules"), ("GET", "/modules/keys"), ("PUT", "/modules/sms/key"), ("POST", "/modules/sms/check"),
                         ("GET", "/modules/ai/settings"), ("POST", "/modules/programs"), ("GET", "/message-settings")):
        await call(method, path, {}, 403, his)
    # the terminal is an app on a phone: there is nothing to connect
    assert await call("GET", "/modules/active", headers={}) == ["terminal"]
    assert {m["state"] for m in await call("GET", "/modules") if m["type"] != "file" and m["id"] != "terminal"} == {"none"}


async def test_key_is_encrypted_and_never_comes_back(call, outside):
    await call("PUT", "/modules/sms", {"enabled": True}, 409)
    for wrong in ({"key": "", "name": "XPRNT"}, {"key": "short", "name": "XPRNT"}, {"key": KEY, "name": "ПЕЙПЕР"}, {"key": KEY + "ї", "name": "X"}):
        await call("PUT", "/modules/sms/key", wrong, 422)
    keys = await call("PUT", "/modules/sms/key", {"key": KEY, "name": "XPRNT"})
    assert keys["sms"] == {"sender": "XPRNT", "keyEnd": "7890"}
    row = (await rows(ModuleKeys))[0]
    assert KEY not in row.secret and vault.unseal(row.secret) == KEY
    assert KEY not in json.dumps([await call("GET", p) for p in ("/modules", "/modules/keys", "/modules/active")])
    assert await call("GET", "/modules/active", headers={}) == ["terminal", "sms"] and await state_of(call, "sms") == "works"
    # the sender changes without the key
    assert (await call("PUT", "/modules/sms/key", {"key": "", "name": "PAPERFOX"}))["sms"] == {"sender": "PAPERFOX", "keyEnd": "7890"}
    assert (await call("GET", "/modules/sms/impact"))["hides"]
    assert (await call("PUT", "/modules/sms", {"enabled": False}))["state"] == "off"
    assert await call("GET", "/modules/active", headers={}) == ["terminal"]
    await call("DELETE", "/modules/sms/key")
    assert await state_of(call, "sms") == "none" and await rows(ModuleKeys) == []
    await call("PUT", "/modules/kasa/key", {"key": KEY}, 404)


async def test_another_secret_of_the_server(call, outside, monkeypatch):
    await call("PUT", "/modules/ai/key", {"key": KEY})
    # a new secret of its own: what was sealed with the old one still opens
    monkeypatch.setattr(settings, "MODULE_KEYS_SECRET", "one more secret")
    assert (await call("POST", "/modules/ai/check"))["ok"]
    monkeypatch.setattr(settings, "JWT_SECRET", "lost")
    row = (await rows(ModuleKeys))[0]
    assert vault.unseal(row.secret) is None


async def test_checks(call, outside):
    await call("PUT", "/modules/google/key", {"key": KEY, "name": "id.apps"})
    assert await state_of(call, "google") == "works"
    outside.state["google"] = "invalid_client"
    assert not (await call("POST", "/modules/google/check"))["ok"]
    # it does not answer, but its buttons stay
    assert await state_of(call, "google") == "silent" and "google" in await call("GET", "/modules/active")
    outside.state["sms"] = 301
    await call("PUT", "/modules/sms/key", {"key": KEY, "name": "XPRNT"})
    assert await state_of(call, "sms") == "silent"
    await call("POST", "/modules/nothing/check", status=404)


async def test_edo_has_a_token_per_company(call, outside):
    c = {"form": "fop", "name": "Тестовий", "code": "", "vatCode": "", "address": "", "director": "", "tax": "single2", "vat": False,
         "retail": True, "otherIncome": {"year": 0, "amount": 0}, "isDefault": True, "accounts": []}
    a, b = [(await call("PUT", "/own-companies/new", c))["id"] for _ in range(2)]
    await call("PUT", "/modules/edo/key", {"key": KEY, "companyId": "nobody"}, 404)
    await call("PUT", "/modules/edo/key", {"key": KEY, "companyId": a})
    assert (await call("PUT", "/modules/edo/key", {"key": KEY + "b", "companyId": b}))["edo"] == {a: "7890", b: "890b"}
    outside.state["edo"] = 403
    assert (await call("POST", "/modules/edo/check"))["text"] == "Тестовий: Сервіс не приймає ключ"
    assert (await call("DELETE", f"/modules/edo/key?companyId={a}"))["edo"] == {b: "890b"}


async def test_ai(call, outside):
    s = await call("GET", "/modules/ai/settings")
    assert s["features"]["help"] and not s["auto"]["on"]
    await call("PUT", "/modules/ai/settings", {**s, "model": "local", "server": ""}, 422)
    await call("PUT", "/modules/ai/settings", {**s, "auto": {**s["auto"], "on": True, "minutes": 0}}, 422)
    await call("PUT", "/modules/ai/key", {"key": KEY})
    await call("PUT", "/modules/ai/settings", {**s, "features": {**s["features"], "help": False}})
    assert await call("GET", "/modules/active") == ["terminal", "ai", "ai.invoices"]
    # the local model needs no key
    await call("DELETE", "/modules/ai/key")
    assert await call("GET", "/modules/active") == ["terminal"]
    await call("PUT", "/modules/ai/settings", {**s, "model": "local", "server": "http://10.0.0.5:8000"})
    # connected, but «Довідка» is answered by Claude only
    on = await call("GET", "/modules/active")
    assert "ai.help" not in on and "ai" in on and await state_of(call, "ai") == "silent"


async def test_programs(call, outside):
    works = {m["id"] for m in await call("GET", "/modules") if m["state"] == "works"}
    assert works == {"background", "halftone", "imposition", "preflight", "terminal"}
    address = {"url": "http://192.168.1.20:8090/", "key": "secret-of-it"}
    for wrong in ("ftp://a", "nothing", "http://user:1@192.168.1.20", "http://192.168.1.21"):
        await call("POST", "/modules/programs/check", {"url": wrong}, 422)
    assert (await call("POST", "/modules/programs/check", address))["name"] == "Растр"
    p = await call("POST", "/modules/programs", address, 201)
    assert (p["values"], p["hasKey"], p["source"], p["enabled"]) == ({"step": 3, "shape": "circle"}, True, "http://192.168.1.20:8090", True)
    assert outside.asked[-1].headers["authorization"] == "Bearer secret-of-it"
    await call("POST", "/modules/programs", address, 409)
    assert (await call("PUT", f"/modules/programs/{p['id']}", {"values": {"step": 4.5}}))["values"]["step"] == 4.5
    for wrong in ({"step": 40}, {"shape": "star"}, {"nothing": 1}, {"step": True}):
        await call("PUT", f"/modules/programs/{p['id']}", {"values": wrong}, 422)
    outside.state["manifest"] = None
    assert not (await call("POST", f"/modules/{p['id']}/check"))["ok"]
    assert await state_of(call, p["id"]) == "silent"
    await call("DELETE", f"/modules/programs/{p['id']}", status=204)
    await call("DELETE", "/modules/programs/halftone", status=409)
    outside.state["manifest"] = {**MANIFEST, "params": [{**MANIFEST["params"][0], "default": 99}]}
    await call("POST", "/modules/programs/check", address, 422)


async def test_one_program_at_a_place(call, outside):
    await call("PUT", "/modules/roll", {"enabled": True}, 409)
    outside.state["manifest"] = {**MANIFEST, "place": "preflight", "params": []}
    p = await call("POST", "/modules/programs", {"url": "http://192.168.1.20"}, 201)
    assert not p["enabled"]  # the built-in one works there
    await call("PUT", f"/modules/{p['id']}", {"enabled": True})
    assert await state_of(call, "preflight") == "off"
    outside.state["manifest"] = {**MANIFEST, "place": "roll", "params": []}
    roll = await call("POST", "/modules/programs", {"url": "http://192.168.1.20:81"}, 201)
    ids = [m["id"] for m in await call("GET", "/modules")]
    assert roll["id"] in ids and "roll" not in ids
    await call("DELETE", f"/modules/programs/{roll['id']}", status=204)
    assert await state_of(call, "roll") == "none"
    assert len(await rows(FilePrograms)) == 5


async def test_sign_in_by_sms(api, boss, call, outside):
    app.state.otp_service = OTPService(app.state.redis)
    phone = "+380501112233"
    await call("POST", "/auth/sms/send-code", {"phone": phone}, 409, {})
    await call("PUT", "/modules/sms/key", {"key": KEY, "name": "XPRNT"})
    # a stranger gets no paid SMS and does not learn it
    outside.asked.clear()
    stranger = await call("POST", "/auth/sms/send-code", {"phone": "+380509998877"}, headers={})
    assert outside.asked == [] and "dev_code" not in stranger
    await call("PUT", "/employees/new", person(phone=phone))
    code = (await call("POST", "/auth/sms/send-code", {"phone": phone}, headers={}))["dev_code"]
    sent = json.loads(outside.asked[-1].content)
    assert (sent["sms"]["sender"], sent["recipients"], code in sent["sms"]["text"]) == ("XPRNT", ["380501112233"], True)
    assert outside.asked[-1].headers["authorization"] == f"Bearer {KEY}"
    assert (await call("POST", "/auth/sms/verify", {"phone": phone, "code": code}, headers={}))["access_token"]
    # a refusal in the body of the answer is a refusal
    outside.state["sms"] = 301
    await call("POST", "/auth/sms/send-code", {"phone": phone}, 502, {})
    await call("PUT", "/modules/sms", {"enabled": False})
    await call("POST", "/auth/sms/send-code", {"phone": phone}, 409, {})


async def test_sign_in_by_google(api, boss, call, outside):
    await call("GET", "/auth/google?panel=true", status=409)
    await call("PUT", "/modules/google/key", {"key": KEY, "name": "id.apps"})

    async def enter(email: str, status: int):
        outside.state["email"] = email
        url = httpx.URL((await call("GET", "/auth/google?panel=true", headers={}))["auth_url"])
        assert url.params["redirect_uri"] == "http://localhost:3002/auth/google/callback"
        back = f"/auth/google/callback?code=good&state={url.params['state']}"
        r = await call("GET", back, status=status, headers={})
        await call("GET", back, status=400, headers={})  # once
        return r

    before = len((await call("GET", "/employees"))["employees"])
    assert "немає" in (await enter("stranger@test.example", 403))["detail"]
    await call("PUT", "/employees/new", person(email="p@test.example"))
    outside.state["verified"] = False
    await enter("p@test.example", 403)
    outside.state["verified"] = True
    token = (await enter("p@test.example", 200))["access_token"]
    me = await call("GET", "/users/me", headers={"Authorization": f"Bearer {token}"})
    assert me["email"] == "p@test.example"
    assert len((await call("GET", "/employees"))["employees"]) == before + 1


async def test_printing_of_a_branch(api, boss, call):
    second = (await call("PUT", "/branches/new", branch()))["id"]
    s = await call("GET", "/print-settings")
    home = s["branchId"]
    assert (s["agent"], s["printers"], len(s["forms"])) == (False, [], 7)
    s["printers"] = [{"id": "a", "name": "Наліпки", "papers": ["label60x40"]}]
    s["forms"]["label"] = {"printerId": "a", "copies": 2, "auto": False}
    saved = await call("PUT", f"/print-settings?branchId={second}", s)
    assert saved["branchId"] == second and saved["forms"]["label"]["copies"] == 2
    assert (await call("GET", f"/print-settings?branchId={home}"))["printers"] == []
    await call("GET", "/print-settings?branchId=nothing", status=404)
    for form in ({"printerId": "b"}, {"copies": 10}, {"auto": True}):
        await call("PUT", "/print-settings", {**s, "forms": {**s["forms"], "label": {**s["forms"]["label"], **form}}}, 422)
    await call("PUT", "/print-settings", {**s, "forms": {**s["forms"], "invoice": {"printerId": "a", "copies": 1, "auto": False}}}, 422)
    _, his = await staff_of(api, boss, "manager")
    assert (await call("GET", f"/print-settings?branchId={second}", headers=his))["printers"]
    await call("PUT", "/print-settings", s, 403, his)


async def test_messages_and_discounts(api, boss, call):
    m = await call("GET", "/message-settings")
    assert len(m["templates"]) == 6 and m["from"] == "09:00"
    m["templates"][5]["text"] = "Замовлення {order} скасовано"
    assert await call("PUT", "/message-settings", m) == m == await call("GET", "/message-settings")
    for text in ("", "{ttn}", "{order", "{}"):
        bad = json.loads(json.dumps(m))
        bad["templates"][5]["text"] = text
        await call("PUT", "/message-settings", bad, 422)
    await call("PUT", "/message-settings", {**m, "from": "21:00"}, 422)
    await call("PUT", "/message-settings", {**m, "templates": m["templates"][:2]}, 422)
    _, his = await staff_of(api, boss, "manager")
    assert await call("GET", "/discount-settings", headers=his) == {"managerItemPct": 20, "managerOrderPct": 20}
    await call("PUT", "/discount-settings", {"managerItemPct": 5, "managerOrderPct": 5}, 403, his)
    await call("PUT", "/discount-settings", {"managerItemPct": 101, "managerOrderPct": 5}, 422)
    await call("PUT", "/discount-settings", {"managerItemPct": 10, "managerOrderPct": 5})
    assert (await call("GET", "/discount-settings"))["managerItemPct"] == 10
