"""Connections of the own companies: cash registers, LiqPay and monopay, bank statements, and the rules of «Каса» and «Банк».

A key is stored encrypted in `module_keys` and never comes back; it is checked with the service before it is saved.
"""
import re
import uuid
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.module import ModuleKeys
from src.models.money import CashShifts, MoneyConnections, Receipts
from src.models.staff import Branches, OwnCompanies
from src.schemas.module import CheckResult
from src.schemas.money import ConnectionInput, MoneyRules
from src.services import acquiring, banks, gateways, kasa, modules, panel
from src.services.access import utcnow
from src.services.order_base import short_name
from src.services.receipts import rules_of
from src.services.staff import bad, conflict, missing, today

NO_CONNECTION = "Підключення не знайдено"
BANKS = ("privat", "mono")
SERVICES = ("prro", *acquiring.SERVICES, *BANKS)


def scope(company_id: Any, branch: str) -> str:
    return f"{company_id}:{branch}" if branch else str(company_id)


async def stored(db: AsyncSession, service: Optional[str] = None) -> list[MoneyConnections]:
    q = select(MoneyConnections).order_by(MoneyConnections.created_at)
    return list((await db.execute(q.where(MoneyConnections.service == service) if service else q)).scalars())


async def connection(db: AsyncSession, company_id: Any, service: str, branch: str = "", lock: bool = False) -> Optional[MoneyConnections]:
    q = select(MoneyConnections).where(
        MoneyConnections.company_id == company_id, MoneyConnections.service == service, MoneyConnections.branch == branch
    )
    q = q.with_for_update().execution_options(populate_existing=True) if lock else q
    return (await db.execute(q)).scalar_one_or_none()


async def key_of(db: AsyncSession, c: MoneyConnections) -> Optional[str]:
    return await modules.secret_of(db, modules.MONEY[c.service], scope(c.company_id, c.branch))


# ---------------------------------------------------------------- the page

async def view(db: AsyncSession) -> dict[str, Any]:
    ends = {(k.module_id, k.scope): k.key_end for k in (await db.execute(select(ModuleKeys))).scalars()}
    connections: dict[str, dict[str, Any]] = {}
    registers: dict[str, Any] = {}
    for c in await stored(db):
        own = scope(c.company_id, c.branch)
        out = {
            "state": "error" if c.error else "on", "keyEnd": ends.get((modules.MONEY[c.service], own), ""), "name": c.name,
            "test": c.test, "account": c.account, "from": c.since, "error": c.error,
        }
        if c.service in BANKS:
            out["accounts"] = [{"id": f"{a['iban']}:{a['currency']}", "iban": a["iban"], "currency": a["currency"]} for a in banks.accounts_of(c.info)]
        if c.service == "prro":
            registers[own] = out
        else:
            connections.setdefault(str(c.company_id), {})[c.service] = out
    return {"rules": await rules_of(db), "connections": connections, "registers": registers}


async def save_rules(db: AsyncSession, b: MoneyRules) -> None:
    if not 1 <= b.poll_minutes <= 60:
        raise bad("Оновлювати виписку можна кожні 1–60 хв")
    await panel._save(db, "money", b.model_dump(by_alias=True))


# ---------------------------------------------------------------- what a service says about a key

Found = tuple[Optional[str], dict[str, Any]]


async def _register(db: AsyncSession, company: OwnCompanies, branch: str, key: str, b: ConnectionInput) -> Found:
    a = await kasa.execute(key, kasa.STATUS)
    if not a.ok:
        return a.text, {}
    fiscal, code = a.info.get("isFis") == 1, str(a.info.get("edrpou") or "")
    if fiscal and b.test:
        return "Це справжня каса: вимкніть «Тестова каса»", {}
    if not fiscal and not b.test:
        return "Це тестова каса: увімкніть «Тестова каса»", {}
    if fiscal and company.code and code and code != company.code:
        return f"Каса належить іншій компанії: код {code}", {}
    number = str(a.info.get("fisid") or "")
    for c in await stored(db, "prro"):
        if number and c.info.get("fisid") == number and (c.company_id, c.branch) != (company.id, branch):
            return "Цю касу вже підключено", {}
    return None, {"fisid": number, "drawer": a.drawer}


async def _bank(db: AsyncSession, company: OwnCompanies, bank: str, key: str, b: ConnectionInput) -> Found:
    saved = await connection(db, company.id, bank)
    try:
        if b.accounts:
            found = {a.key: a for a in await banks.business_accounts(bank, key)}
            if not set(b.accounts) <= set(found):
                return f"{banks.NAME[bank]} не знає такого рахунку: отримайте список ще раз", {}
            chosen = [a for k, a in found.items() if k in b.accounts]
        else:
            tail = re.sub(r"\s", "", b.name).upper()
            # the last digits are shown after the first time, the whole number is known
            known = next((a["iban"] for a in banks.accounts_of(saved.info) if tail and a["iban"].endswith(tail)), "") if saved else ""
            chosen = [await banks.account_of(bank, key, known or b.name)]
    except banks.BankError as e:
        return e.text, {}
    return None, {"accounts": [{"id": a.id, "iban": a.iban, "currency": a.currency, "balance": float(a.balance)} for a in chosen]}


def _names(accounts: list[dict[str, Any]]) -> str:
    """As the connection is shown: the last digits of its accounts."""
    ends = list(dict.fromkeys(a["iban"][-4:] for a in accounts))
    return ", ".join(ends) if len(ends) <= 4 else f"{', '.join(ends[:3])} та ще {len(ends) - 3}"


async def bank_accounts(db: AsyncSession, company_id: str, service: str, b: ConnectionInput) -> dict[str, Any]:
    """What the token opens, to choose from."""
    company, _ = await _target(db, company_id, service, None)
    if service not in BANKS:
        raise missing(NO_CONNECTION)
    saved = await connection(db, company.id, service)
    key = b.key or (await key_of(db, saved) if saved else "")
    if not key or not re.fullmatch(r"[\x21-\x7e]{8,}", key):
        raise bad("Вкажіть ключ" if not key else "Ключ закороткий" if len(key) < 8 else "У ключі зайві знаки")
    try:
        found = await banks.business_accounts(service, key)
    except banks.BankError as e:
        raise bad(e.text)
    return {"accounts": [{"id": a.key, "iban": a.iban, "currency": a.currency, "balance": float(a.balance)} for a in found]}


async def _seller(service: str, key: str, b: ConnectionInput) -> Found:
    if service == "liqpay":
        if not b.name:
            return "Вкажіть публічний ключ", {}
        if b.name.startswith("sandbox_") != b.test:
            return "Це справжній ключ: вимкніть «Тестовий режим»" if b.test else "Це тестовий ключ: увімкніть «Тестовий режим»", {}
    try:
        return None, {"seller": await gateways.seller(service, b.name, key) or b.name}
    except gateways.GatewayError as e:
        return e.text, {}


async def _ask(db: AsyncSession, company: OwnCompanies, service: str, branch: str, key: str, b: ConnectionInput) -> Found:
    if service in BANKS:
        return await _bank(db, company, service, key, b)
    if service in acquiring.SERVICES:
        return await _seller(service, key, b)
    return await _register(db, company, branch, key, b)


async def _target(db: AsyncSession, company_id: str, service: str, branch_id: Optional[str]) -> tuple[OwnCompanies, str]:
    try:
        company = await db.get(OwnCompanies, uuid.UUID(company_id))
        # a company without a cash register needs only the statements
        if not company or service not in SERVICES or not (company.retail or service in BANKS):
            raise ValueError
        if service != "prro":
            return company, ""
        branch = await db.get(Branches, uuid.UUID(branch_id or ""))
        if not branch:
            raise ValueError
    except ValueError:
        raise missing(NO_CONNECTION)
    return company, str(branch.id)


async def _probe(db: AsyncSession, company: OwnCompanies, service: str, branch: str, b: ConnectionInput) -> tuple[Optional[str], dict[str, Any], str]:
    key = b.key
    if key and not re.fullmatch(r"[\x21-\x7e]{8,}", key):
        return "Ключ закороткий" if len(key) < 8 else "У ключі зайві знаки", {}, ""
    if not key:
        saved = await connection(db, company.id, service, branch)
        if not saved:
            return "Вкажіть ключ", {}, ""
        key = await key_of(db, saved) or ""
        if not key:
            return modules.UNREADABLE, {}, ""
    problem, info = await _ask(db, company, service, branch, key, b)
    return problem, info, key


async def check(db: AsyncSession, company_id: str, service: str, branch_id: Optional[str], b: ConnectionInput) -> CheckResult:
    company, branch = await _target(db, company_id, service, branch_id)
    problem, _, _ = await _probe(db, company, service, branch, b)
    return CheckResult(ok=not problem, text=problem or "Звʼязок є")


async def _busy(db: AsyncSession, company_id: uuid.UUID, branch: str) -> Optional[str]:
    """Why a register cannot be changed for another one or taken away now."""
    branch_id = uuid.UUID(branch)
    shift = select(CashShifts.id).where(CashShifts.company_id == company_id, CashShifts.branch_id == branch_id, CashShifts.closed_at.is_(None))
    if (await db.execute(shift)).first():
        return "Спершу закрийте зміну"
    hung = select(Receipts.id).where(Receipts.company_id == company_id, Receipts.branch_id == branch_id, Receipts.state == "error", Receipts.uncertain)
    return "Є чеки без відповіді каси: спершу повторіть їх у «Помилках»" if (await db.execute(hung.limit(1))).first() else None


async def connect(db: AsyncSession, company_id: str, service: str, branch_id: Optional[str], b: ConnectionInput) -> None:
    company, branch = await _target(db, company_id, service, branch_id)
    pays = service in acquiring.SERVICES
    if pays and not (b.account and await connection(db, company.id, b.account)):
        raise bad("Виберіть рахунок для виплат")
    if not b.name and not pays and not (service in BANKS and b.accounts):
        raise bad("Вкажіть рахунок" if service in BANKS else "Вкажіть назву")
    if service in BANKS and (not b.from_ or b.from_ > today()):
        raise bad("Вкажіть, з якого дня завантажувати виписку")
    problem, info, key = await _probe(db, company, service, branch, b)
    if problem:
        raise bad(problem)
    c = await connection(db, company.id, service, branch, lock=True)
    if c and service == "prro" and c.info.get("fisid") != info["fisid"] and (busy := await _busy(db, company.id, branch)):
        raise conflict(busy)
    if c and pays and c.info.get("seller") != info["seller"] and (waits := await acquiring.busy(db, company.id, service)):
        raise conflict(waits)
    if not c:
        c = MoneyConnections(company_id=company.id, service=service, branch=branch, drawer=0)
        db.add(c)
    drawer = info.pop("drawer", None)
    if drawer is not None:
        c.drawer = drawer
    if service in BANKS:
        # the same account goes on from where it was, unless an earlier day is asked for
        if c.since and b.from_ >= c.since:
            old = {(a["iban"], a["currency"]): a for a in banks.accounts_of(c.info)}
            info["accounts"] = [{**old.get((a["iban"], a["currency"]), {}), **a} for a in info["accounts"]]
        b.name = _names(info["accounts"])
    c.name, c.test, c.info, c.error, c.asked_at = b.name, b.test, info, None, utcnow()
    c.account, c.since = b.account if pays else None, b.from_ if service in BANKS else None
    if b.key:
        await modules.save_secret(db, modules.MONEY[service], key, scope(company.id, branch))
    await db.commit()


async def disconnect(db: AsyncSession, company_id: str, service: str, branch_id: Optional[str]) -> None:
    company, branch = await _target(db, company_id, service, branch_id)
    c = await connection(db, company.id, service, branch, lock=True)
    if not c:
        return
    if service == "prro" and (busy := await _busy(db, company.id, branch)):
        raise conflict(busy)
    if service in acquiring.SERVICES and (waits := await acquiring.busy(db, company.id, service)):
        raise conflict(waits)
    if service in BANKS:
        for x in await stored(db):
            if x.company_id == company.id and x.account == service:
                raise conflict(f"На рахунок {banks.NAME[service]} приходять виплати {gateways.NAME[x.service]}")
    if row := await db.get(ModuleKeys, (modules.MONEY[service], scope(company.id, branch))):
        await db.delete(row)
    await db.delete(c)
    await db.commit()


async def check_module(db: AsyncSession, module_id: str) -> Optional[str]:
    """Asks about every connection of a module; the first problem."""
    first = None
    for c in await stored(db):
        if modules.MONEY[c.service] != module_id:
            continue
        company = await db.get(OwnCompanies, c.company_id)
        chosen = [f"{a['iban']}:{a['currency']}" for a in banks.accounts_of(c.info)] if c.service in BANKS else []
        problem, _, _ = await _probe(db, company, c.service, c.branch, ConnectionInput(name=c.name, test=c.test, account=c.account, accounts=chosen))
        c.error, c.asked_at = {"code": None, "text": problem} if problem else None, utcnow()
        if problem and not first:
            first = f"{short_name(company)}: {problem}"
    return first
