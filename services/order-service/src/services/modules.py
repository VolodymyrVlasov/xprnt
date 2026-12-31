"""«Модулі»: state, switches, keys and checks of the services, and the programs for files.

A new service: its description in panel_default.json (compared with admin-v2 by a test), a
branch in `_has_connection` and in `_ask`.
A section asks `is_on` before it uses a module and takes the key with `secret_of`.
"""
import json
import logging
import uuid
from copy import deepcopy
from pathlib import Path
from typing import Any, Optional

import httpx
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.models.module import FilePrograms, ModuleKeys, Modules
from src.models.money import CashShifts, MoneyConnections, Receipts
from src.models.order import Orders
from src.models.staff import OwnCompanies
from src.schemas.module import AiSettings, CheckResult, KeyInput, Manifest, ProgramInput
from src.services import connections
from src.services.access import aware, utcnow
from src.services.google_auth import GoogleAuthService
from src.services.order_states import QUOTES
from src.services.sms import TurboSMSService
from src.services.staff import bad, conflict, missing
from src.services.vault import seal, unseal

logger = logging.getLogger(__name__)

DEFAULT = json.loads((Path(__file__).parent.parent / "panel_default.json").read_text(encoding="utf-8"))
SERVICES: dict[str, dict] = {m["id"]: m for m in DEFAULT["services"]}
# modules with a key of their own: PUT /modules/{id}/key
# «Нова Пошта» has its own form: services/delivery.py
KEYED = ("sms", "google", "ai", "edo")
# service of a company (money_connections) → its module; the keys are entered in money_settings.py
MONEY = {"prro": "kasa", "privat": "privat", "mono": "mono", "liqpay": "liqpay", "monopay": "monopay"}
PLACES = tuple(DEFAULT["programText"])
UNREADABLE = "Ключ не читається: введіть його ще раз"
MANIFEST_BYTES = 200_000


# ---------------------------------------------------------------- keys

async def _keys(db: AsyncSession, module_id: Optional[str] = None) -> list[ModuleKeys]:
    q = select(ModuleKeys).order_by(ModuleKeys.scope)
    return list((await db.execute(q.where(ModuleKeys.module_id == module_id) if module_id else q)).scalars())


async def secret_of(db: AsyncSession, module_id: str, scope: str = "") -> Optional[str]:
    """The key itself, only for a request to the service: never put it into an answer or a log."""
    row = await db.get(ModuleKeys, (module_id, scope))
    return unseal(row.secret) if row else None


async def save_secret(db: AsyncSession, module_id: str, value: str, scope: str = "") -> None:
    """Without commit."""
    row = await db.get(ModuleKeys, (module_id, scope))
    if not row:
        row = ModuleKeys(module_id=module_id, scope=scope)
        db.add(row)
    row.secret, row.key_end = seal(value), value[-4:]


async def _row(db: AsyncSession, module_id: str) -> Modules:
    row = await db.get(Modules, module_id)
    if not row:
        row = Modules(id=module_id, enabled=True, settings={})
        db.add(row)
        await db.flush()
    return row


async def keys_view(db: AsyncSession) -> dict:
    rows = {m.id: m for m in (await db.execute(select(Modules))).scalars()}
    keys = await _keys(db)
    end = {k.module_id: k.key_end for k in keys if not k.scope}
    name = lambda i: rows[i].settings.get("name", "") if i in rows else ""  # noqa: E731
    return {
        "sms": {"sender": name("sms"), "keyEnd": end.get("sms", "")},
        "google": {"clientId": name("google"), "keyEnd": end.get("google", "")},
        "ai": {"keyEnd": end.get("ai", "")},
        "edo": {k.scope: k.key_end for k in keys if k.module_id == "edo"},
    }


async def _company(db: AsyncSession, company_id: str) -> str:
    try:
        found = await db.get(OwnCompanies, uuid.UUID(company_id))
    except ValueError:
        found = None
    if not found:
        raise missing("Компанію не знайдено")
    return str(found.id)


async def save_key(db: AsyncSession, module_id: str, b: KeyInput) -> None:
    if module_id not in KEYED:
        raise missing("Ключ цього модуля зберігається інакше")
    scope = await _company(db, b.company_id) if module_id == "edo" else ""
    if not b.key and not await db.get(ModuleKeys, (module_id, scope)):
        raise bad("Вкажіть ключ")
    if b.key and (len(b.key) < 8 or not b.key.isascii() or not b.key.isprintable()):
        raise bad("Ключ закороткий" if len(b.key) < 8 else "У ключі зайві знаки")
    if module_id == "sms" and not (0 < len(b.name) <= 11 and all(c.isascii() and (c.isalnum() or c in "_ .-") for c in b.name)):
        raise bad("Підпис: до 11 латинських літер або цифр")
    if module_id == "google" and not b.name:
        raise bad("Вкажіть Client ID")
    row = await _row(db, module_id)
    if module_id in ("sms", "google"):
        row.settings = {**row.settings, "name": b.name}
    if b.key:
        await save_secret(db, module_id, b.key, scope)
    await db.commit()
    # the key is kept even when the service is away now: the state will say it
    await check_service(db, module_id)


async def drop_key(db: AsyncSession, module_id: str, company_id: str) -> None:
    if module_id not in KEYED:
        raise missing("Ключ цього модуля зберігається інакше")
    row = await db.get(ModuleKeys, (module_id, company_id if module_id == "edo" else ""))
    if row:
        await db.delete(row)
        module = await _row(db, module_id)
        module.error = module.checked_at = None
        await db.commit()
        if await _connected(db, module_id):
            await check_service(db, module_id)


# ---------------------------------------------------------------- services

def _ai(row: Optional[Modules]) -> dict:
    saved = row.settings if row else {}
    default = deepcopy(DEFAULT["ai"])
    return {**default, **saved, "features": {**default["features"], **saved.get("features", {})}}


async def ai_settings(db: AsyncSession) -> dict:
    return _ai(await db.get(Modules, "ai"))


async def save_ai(db: AsyncSession, b: AiSettings) -> dict:
    if b.auto.on and not 1 <= b.auto.minutes <= 60:
        raise bad("Відповідь ШІ: через 1–60 хв")
    if b.model == "local":
        if not b.server:
            raise bad("Вкажіть адресу локальної моделі")
        _address(b.server)
    row = await _row(db, "ai")
    before = _ai(row)
    row.settings = b.model_dump(by_alias=True)
    moved = (before["model"], before["server"]) != (b.model, b.server)
    if moved:
        row.error = row.checked_at = None
    await db.commit()
    if moved and await _connected(db, "ai"):
        await check_service(db, "ai")
    return await ai_settings(db)


def _has_connection(module_id: str, row: Optional[Modules], keyed: set[str]) -> bool:
    if module_id == "terminal":
        # an app on a phone: there is nothing to connect
        return True
    if module_id == "ai" and _ai(row)["model"] == "local":
        return bool(_ai(row)["server"])
    return module_id in keyed


async def _connected(db: AsyncSession, module_id: str) -> bool:
    return _has_connection(module_id, await db.get(Modules, module_id), {k.module_id for k in await _keys(db, module_id)})


async def _states(db: AsyncSession) -> dict[str, tuple[bool, bool, Optional[Modules]]]:
    """id → connected, switched on, the saved row"""
    rows = {m.id: m for m in (await db.execute(select(Modules))).scalars()}
    keyed = {k.module_id for k in await _keys(db)}
    out = {}
    for i in SERVICES:
        row = rows.get(i)
        out[i] = (_has_connection(i, row, keyed), row.enabled if row else True, row)
    return out


async def is_on(db: AsyncSession, module_id: str) -> bool:
    has, enabled, _ = (await _states(db))[module_id]
    return has and enabled


async def switched_on(db: AsyncSession, module_id: str) -> bool:
    """The switch alone, whatever the connection."""
    row = await db.get(Modules, module_id)
    return row.enabled if row else True


async def active(db: AsyncSession) -> list[str]:
    states = await _states(db)
    on = [i for i, (has, enabled, _) in states.items() if has and enabled]
    if "ai" in on:
        ai = _ai(states["ai"][2])
        # «Довідка» is answered by Claude only: a model on the own server is not connected there yet
        on += [f"ai.{f}" for f in ("invoices", "help") if ai["features"][f] and (f != "help" or ai["model"] == "haiku")]
    return on


def _service_out(module_id: str, state: tuple[bool, bool, Optional[Modules]], failed: bool) -> dict:
    has, enabled, row = state
    m = {k: v for k, v in SERVICES[module_id].items() if k not in ("hides", "keeps", "waiting")}
    word = "none" if not has else "off" if not enabled else "silent" if failed or (row and row.error) else "works"
    checked = row.checked_at if has and row and row.checked_at else None
    return {**m, "enabled": has and enabled, "checkedAt": checked and aware(checked), "state": word}


async def all_modules(db: AsyncSession) -> list[dict]:
    failed = set((await db.execute(select(MoneyConnections.service).where(MoneyConnections.error.is_not(None)))).scalars())
    failed = {MONEY.get(s) for s in failed}
    return [_service_out(i, s, i in failed) for i, s in (await _states(db)).items()] + [_program_module(p) for p in await programs(db)]


async def one(db: AsyncSession, module_id: str) -> dict:
    found = next((m for m in await all_modules(db) if m["id"] == module_id), None)
    if not found:
        raise missing("Модуль не знайдено")
    return found


async def impact(db: AsyncSession, module_id: str) -> dict:
    m = await one(db, module_id)
    text = DEFAULT["programText"][m["program"]["place"]] if m["type"] == "file" else SERVICES[module_id]
    n = await _waiting(db, text) if "waiting" in text else 0
    waiting = {"count": n, "text": plural(n, text["waiting"])} if n else None
    return {"hides": text["hides"], "keeps": text["keeps"], "waiting": waiting, "blocked": await _blocked(db, module_id)}


def plural(n: int, forms: list[str]) -> str:
    few = n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14)
    return forms[0 if n % 10 == 1 and n % 100 != 11 else 1 if few else 2]


async def _waiting(db: AsyncSession, m: dict) -> int:
    """Open cases that will stop with the module."""
    if m["type"] == "channel":
        from src.services.chats import clients_waiting

        return await clients_waiting(db, m["channel"])
    if m["type"] == "fiscal":
        q = select(func.count()).select_from(Receipts).where(Receipts.state == "error")
    elif m["type"] == "delivery":
        # taken to work, but still without a ТТН
        off = (*QUOTES, "canceled", "returned", "shipped", "successful")
        places = (await db.execute(select(Orders.delivery).where(Orders.status.not_in(off)))).scalars()
        return sum(d["type"] == "np" and not d.get("ttn") for d in places)
    else:
        off = ("calculation", "remind", "canceled", "returned", "successful")
        q = select(func.count()).select_from(Orders).where(
            Orders.payment_method == m["method"], Orders.payment_status == "pending", Orders.total > 0, Orders.status.not_in(off)
        )
    return (await db.execute(q)).scalar_one()


async def _blocked(db: AsyncSession, module_id: str) -> Optional[str]:
    if module_id != "kasa":
        return None
    open_shift = await db.execute(select(CashShifts.id).where(CashShifts.closed_at.is_(None)).limit(1))
    return "Спершу закрийте зміну" if open_shift.first() else None


async def switch(db: AsyncSession, module_id: str, enabled: bool) -> dict:
    if module_id in SERVICES:
        if enabled and not await _connected(db, module_id):
            raise conflict("Спершу підключіть модуль")
        if not enabled and (blocked := await _blocked(db, module_id)):
            raise conflict(blocked)
        (await _row(db, module_id)).enabled = enabled
    else:
        p = await _program(db, module_id)
        # files are checked and laid out by one program; several effects of an image live together
        if enabled and p.place != "image":
            for other in await _stored_programs(db):
                if other.place == p.place:
                    other.enabled = False
        p.enabled = enabled
    await db.commit()
    return await one(db, module_id)


async def _ask(db: AsyncSession, module_id: str) -> Optional[str]:
    """What is wrong with the connection; None — it works."""
    if module_id in MONEY.values():
        from src.services import money_settings

        return await money_settings.check_module(db, module_id)
    if SERVICES[module_id]["type"] == "channel" and module_id != "sms":
        from src.services import channels

        return await channels.ask(db, module_id)
    row = await _row(db, module_id)
    if module_id == "ai" and _ai(row)["model"] == "local":
        return await connections.local_model(_ai(row)["server"])
    name = row.settings.get("name", "")
    for k in await _keys(db, module_id):
        key = unseal(k.secret)
        if key is None:
            return UNREADABLE
        if module_id == "sms":
            problem = await connections.sms(key, name)
        elif module_id == "google":
            problem = await connections.google(name, key, panel_callback())
        elif module_id == "np":
            problem = await connections.np(key)
        elif module_id == "edo":
            problem = await connections.edo(key)
        else:
            problem = await connections.claude(key)
        if problem and module_id in ("edo", "np"):
            company = await db.get(OwnCompanies, uuid.UUID(k.scope))
            return f"{company.name}: {problem}" if company else problem
        if problem:
            return problem
    return None


async def check_service(db: AsyncSession, module_id: str) -> CheckResult:
    if module_id == "terminal":
        return CheckResult(ok=True, text="Звʼязок є")
    if not await _connected(db, module_id):
        return CheckResult(ok=False, text="Модуль не підключено")
    try:
        problem = await _ask(db, module_id)
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as e:
        # only the type: the text of an error may hold the address or the key
        logger.warning("Module %s does not answer: %s", module_id, type(e).__name__)
        problem = connections.SILENT
    row = await _row(db, module_id)
    row.error, row.checked_at = problem, utcnow()
    await db.commit()
    return CheckResult(ok=not problem, text=problem or "Звʼязок є")


async def check(db: AsyncSession, module_id: str) -> CheckResult:
    return await (check_service if module_id in SERVICES else _check_program)(db, module_id)


# ---------------------------------------------------------------- ready to work

async def sms_service(db: AsyncSession) -> Optional[TurboSMSService]:
    """None — the module is off or not connected."""
    key = await secret_of(db, "sms") if await is_on(db, "sms") else None
    return TurboSMSService(key, (await _row(db, "sms")).settings.get("name", "")) if key else None


def panel_callback() -> str:
    """«Адреса повернення» on the card of the module."""
    return f"{settings.ADMIN_URL.rstrip('/')}/auth/google/callback"


async def google_service(db: AsyncSession, panel: bool) -> Optional[GoogleAuthService]:
    key = await secret_of(db, "google") if await is_on(db, "google") else None
    if not key:
        return None
    client_id = (await _row(db, "google")).settings.get("name", "")
    return GoogleAuthService(client_id, key, panel_callback() if panel else settings.GOOGLE_REDIRECT_URI)


# ---------------------------------------------------------------- programs for files

def _address(url: str) -> str:
    try:
        at = httpx.URL(url)
    except httpx.InvalidURL:
        raise bad("Адреса має вигляд http://192.168.1.20:8090")
    if at.scheme not in ("http", "https"):
        raise bad("Адреса має починатися з http:// або https://")
    if not at.host or at.userinfo or at.query or at.fragment:
        raise bad("Адреса має вигляд http://192.168.1.20:8090")
    return str(at).rstrip("/")


async def _manifest(source: str, key: Optional[str]) -> Manifest:
    """GET {address}/manifest; raises ValueError or an error of httpx."""
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    async with connections.client() as c, c.stream("GET", f"{source}/manifest", headers=headers) as r:
        if r.status_code in (401, 403):
            raise PermissionError
        if r.status_code != 200:
            raise ValueError("Not a manifest")
        body = b""
        async for part in r.aiter_bytes():
            body += part
            if len(body) > MANIFEST_BYTES:
                raise ValueError("Too long")
    return Manifest.model_validate_json(body)


async def ask_program(b: ProgramInput) -> tuple[str, Manifest]:
    source = _address(b.url)
    if not (b.key.isascii() and (not b.key or b.key.isprintable())):
        raise bad("У ключі зайві знаки")
    try:
        return source, await _manifest(source, b.key)
    except PermissionError:
        raise bad("Програма не приймає ключ")
    except ValidationError:
        raise bad("Програма відповіла не так, як очікувалося")
    except (httpx.HTTPError, httpx.InvalidURL, ValueError):
        raise bad("Програма за цією адресою не відповідає")


async def _stored_programs(db: AsyncSession) -> list[FilePrograms]:
    return list((await db.execute(select(FilePrograms).order_by(FilePrograms.created_at, FilePrograms.id))).scalars())


async def _program(db: AsyncSession, program_id: str) -> FilePrograms:
    p = await db.get(FilePrograms, program_id)
    if p:
        return p
    if program_id in PLACES:
        raise conflict("Спершу підключіть програму")
    raise missing("Модуль не знайдено")


async def working(db: AsyncSession, place: str) -> list[FilePrograms]:
    """Programs that are switched on at a place; only an image may have several."""
    return [p for p in await _stored_programs(db) if p.place == place and p.enabled]


def program_out(p: FilePrograms) -> dict:
    return {
        "id": p.id, "name": p.name, "version": p.version, "place": p.place, "params": p.params, "values": p.values,
        "builtin": p.builtin, "source": p.source, "enabled": p.enabled, "hasKey": p.secret is not None,
        "status": "off" if not p.enabled else "works" if p.answers else "silent",
        "checkedAt": p.checked_at and aware(p.checked_at),
    }


async def programs(db: AsyncSession) -> list[dict]:
    stored = await _stored_programs(db)
    # a place nobody works at: only «Розкладка DTF» has no built-in program
    empty = [] if any(p.place == "roll" for p in stored) else [{
        "id": "roll", "name": "Розкладка DTF", "version": "", "place": "roll", "params": [], "values": {}, "builtin": False,
        "source": "", "enabled": False, "hasKey": False, "status": "off", "checkedAt": None,
    }]
    return [program_out(p) for p in stored] + empty


def _program_module(p: dict) -> dict:
    state = "none" if not p["source"] else p["status"]
    return {
        "id": p["id"], "type": "file", "name": p["name"], "enabled": p["enabled"], "checkedAt": p["checkedAt"],
        "state": state, "places": DEFAULT["programText"][p["place"]]["places"], "program": p,
    }


async def add_program(db: AsyncSession, b: ProgramInput) -> dict:
    source, found = await ask_program(b)
    stored = await _stored_programs(db)
    if any(p.source == source for p in stored):
        raise conflict("Цю програму вже підключено")
    p = FilePrograms(
        name=found.name, version=found.version, place=found.place, source=source, builtin=False,
        params=[x.model_dump(by_alias=True) for x in found.params],
        values={x.key: x.default for x in found.params},
        enabled=found.place == "image" or not any(x.place == found.place and x.enabled for x in stored),
        answers=True, secret=seal(b.key) if b.key else None, checked_at=utcnow(),
    )
    db.add(p)
    await db.commit()
    return program_out(p)


def check_values(p: FilePrograms, values: dict[str, Any]) -> None:
    params = {x.key: x for x in Manifest(name=p.name, version=p.version, place=p.place, params=p.params).params}
    for key, value in values.items():
        if key not in params or not params[key].fits(value):
            raise bad(f"Перевірте значення: {params[key].label if key in params else key}")


async def save_values(db: AsyncSession, program_id: str, values: dict[str, Any]) -> dict:
    p = await _program(db, program_id)
    check_values(p, values)
    p.values = {**p.values, **values}
    await db.commit()
    return program_out(p)


async def remove_program(db: AsyncSession, program_id: str) -> None:
    p = await _program(db, program_id)
    if p.builtin:
        raise conflict("Вбудований модуль можна лише вимкнути")
    await db.delete(p)
    await db.commit()


async def _check_program(db: AsyncSession, program_id: str) -> CheckResult:
    p = await _program(db, program_id)
    problem = None
    if not p.builtin:
        key = unseal(p.secret) if p.secret else ""
        try:
            if key is None:
                problem = UNREADABLE
            else:
                await _manifest(p.source, key)
        except PermissionError:
            problem = "Програма не приймає ключ"
        except (httpx.HTTPError, httpx.InvalidURL, ValueError):
            problem = "Програма не відповідає"
    p.answers, p.checked_at = not problem, utcnow()
    await db.commit()
    return CheckResult(ok=not problem, text=problem or "Звʼязок є")


async def seed_programs(db: AsyncSession) -> None:
    """The built-in programs; the values and the switches of the admin stay."""
    for d in DEFAULT["programs"]:
        p = await db.get(FilePrograms, d["id"])
        usual = {x["key"]: x["default"] for x in d["params"]}
        if not p:
            db.add(FilePrograms(**d, values=usual, builtin=True, enabled=True, answers=True))
        elif (p.name, p.version, p.source, p.params) != (d["name"], d["version"], d["source"], d["params"]):
            p.name, p.version, p.source, p.params = d["name"], d["version"], d["source"], d["params"]
            p.values = {**usual, **{k: v for k, v in p.values.items() if k in usual}}
    await db.commit()
