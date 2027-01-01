"""When the statements are asked for, and what is done with the new operations.

The place where the loading has stopped is in `info` of the connection, for every account: `till` — everything before it is here, `part` —
a period of monobank with more operations than it gives at once.
"""
import logging
import uuid
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Any, Optional

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.bank import BankOperations
from src.models.money import MoneyConnections
from src.models.order import OrderPayments
from src.schemas.bank import SyncResult
from src.services import bank, banks, modules
from src.services.access import SYSTEM, aware, utcnow
from src.services.bank_rules import day_of, iban_key, numbers_in
from src.services.order_base import cents
from src.services.receipts import rules_of
from src.services.staff import conflict

logger = logging.getLogger(__name__)
# a transfer may appear in the statement a few days late
OVERLAP = timedelta(days=3)
# monobank answers once a minute
MINUTE = timedelta(seconds=60)


def _period(account: dict[str, Any], first, now: datetime) -> Optional[tuple[datetime, datetime, datetime]]:
    """From, to, and where the period ends when all its parts are loaded; None — nothing to ask for yet."""
    if part := account.get("part"):
        return tuple(datetime.fromisoformat(part[k]) for k in ("from", "to", "end"))  # type: ignore[return-value]
    start = banks.start_of(first or now.date())
    if start >= now:
        return None
    since = max(start, datetime.fromisoformat(account["till"]) - OVERLAP) if account.get("till") else start
    till = min(since + banks.WINDOW, now)
    return since, till, till


async def _load(db: AsyncSession, c: MoneyConnections, iban: str, items: list[banks.Item], res: SyncResult) -> list[uuid.UUID]:
    """`c` is locked, so two requests never load one operation twice. Returns the new income. Without commit."""
    op, added, account = BankOperations, [], iban[-4:]
    # a transfer between two own accounts comes with one id of the bank on both: the second side gets the account added
    again = lambda i: f"{i.external_id}:{iban[-10:]}{i.currency}"  # noqa: E731
    q = select(op.external_id, op.account, op.currency, op.amount).where(
        op.company_id == c.company_id, op.external_id.in_([x for i in items for x in (i.external_id, again(i))])
    )
    known = {e: (a, cur, amount > 0) for e, a, cur, amount in (await db.execute(q)).tuples()}
    accounts = await bank.payout_accounts(db)
    for i in sorted(items, key=lambda x: x.at):
        side = (account, i.currency, i.amount > 0)
        external = i.external_id if known.get(i.external_id, side) == side else again(i)
        if external != i.external_id:
            i = replace(i, external_id=external)
        elif external in known:
            continue
        if external in known or not i.amount:
            continue
        known[external] = side
        hryvnia = i.currency == "UAH"
        if hryvnia and (twin := await _typed(db, c, i)):
            # the row stays one: what the bank says replaces what was typed, the allocations stay
            _fill(twin, c, account, i)
            twin.document_no = i.document_no[:64] or twin.document_no
            for a in twin.allocations:
                mine = OrderPayments.super_payment_id == a.super_payment_id if a.super_payment_id else OrderPayments.id == a.payment_id
                for p in (await db.execute(select(OrderPayments).where(mine))).scalars():
                    p.confirmed_at = utcnow()
            res.confirmed += 1
            continue
        service = hryvnia and bank.payout_service(accounts, c.company_id, c.service, i.party, i.purpose, i.amount)
        # money of the service is not a payment of a client
        kind = "payout" if service else "income" if i.amount > 0 else "expense"
        row = op(id=uuid.uuid4(), company_id=c.company_id, document_no=i.document_no[:64], amount=i.amount, kind=kind, refunds=[], allocations=[])
        _fill(row, c, account, i)
        if kind == "expense" and hryvnia and await _prepared(db, row):
            row.kind = "refund"
        bank.settle(row)
        db.add(row)
        res.added += 1
        # money in a currency waits for a person
        if row.kind == "income" and hryvnia:
            added.append(row.id)
    return added


def _fill(op: BankOperations, c: MoneyConnections, account: str, i: banks.Item) -> None:
    op.external_id, op.bank, op.account, op.at = i.external_id, c.service, account, i.at
    op.currency, op.foreign_amount = i.currency, i.foreign
    op.party, op.party_code, op.party_iban, op.purpose = i.party, i.party_code and i.party_code[:32], i.party_iban and i.party_iban[:40], i.purpose


async def _typed(db: AsyncSession, c: MoneyConnections, i: banks.Item) -> Optional[BankOperations]:
    """The income entered by hand that this operation is."""
    if i.amount <= 0:
        return None
    op = BankOperations
    q = select(op).where(op.company_id == c.company_id, op.external_id.startswith("manual-"), op.amount == i.amount)
    found = list((await db.execute(q.order_by(op.at).with_for_update().execution_options(populate_existing=True))).scalars())
    number = lambda x: x.strip().lstrip("0")  # noqa: E731
    if same := next((x for x in found if i.document_no and number(x.document_no) == number(i.document_no)), None):
        return same
    if c.service != "mono":
        return None
    # monobank does not give the number of the document: the same day and sum, unless the purpose names another order
    named = set(numbers_in(i.purpose))
    near = [x for x in found if x.bank == "mono" and day_of(x.at) == day_of(i.at) and (not named or named & {a.number for a in x.allocations})]
    return near[0] if len(near) == 1 else None


async def _prepared(db: AsyncSession, row: BankOperations) -> bool:
    """The transfer is a refund prepared in «Повернути»: the same sum to the same account."""
    op = BankOperations
    q = select(op).where(op.company_id == row.company_id, op.kind == "income", op.at <= row.at, op.at > row.at - timedelta(days=60))
    q = q.order_by(op.at.desc()).with_for_update().execution_options(populate_existing=True)
    for source in (await db.execute(q)).scalars():
        for n, r in enumerate(source.refunds):
            if not r.get("operationId") and cents(r["amount"]) == -cents(row.amount) and r["iban"] and iban_key(r["iban"]) == iban_key(row.party_iban):
                source.refunds = [{**x, "operationId": str(row.id)} if k == n else x for k, x in enumerate(source.refunds)]
                return True
    return False


async def _allocate_new(db: AsyncSession, ids: list[uuid.UUID], res: SyncResult) -> None:
    """Each in its own transaction: what cannot be allocated waits for a person."""
    if not (await rules_of(db)).allocate_by_number:
        return
    for i in ids:
        try:
            if await bank.by_number(db, SYSTEM, await bank.locked(db, i)):
                res.allocated += 1
            await db.commit()
        except HTTPException:
            await db.rollback()
        except Exception as e:
            await db.rollback()
            logger.warning("An operation is not allocated: %s", type(e).__name__)


async def ask(db: AsyncSession, company_id: uuid.UUID, service: str, every: timedelta, res: SyncResult) -> None:
    """Asks one bank, not sooner than `every` after the last time: every account of ПриватБанк, one of monobank (it answers
    once a minute). Commits; nothing is locked while the bank answers."""
    q = select(MoneyConnections).where(MoneyConnections.company_id == company_id, MoneyConnections.service == service, MoneyConnections.branch == "")
    q = q.with_for_update().execution_options(populate_existing=True)
    c = (await db.execute(q)).scalar_one_or_none()
    now = utcnow()
    if not c or (c.info.get("askedAt") and datetime.fromisoformat(c.info["askedAt"]) > now - every):
        await db.commit()
        return
    jobs = [(a, period) for a in banks.accounts_of(c.info) if (period := _period(a, c.since, now))]
    if service == "mono":
        jobs = sorted(jobs, key=lambda j: j[0].get("askedAt") or "")[:1]
    if not jobs:
        await db.commit()
        return
    key = await modules.secret_of(db, service, str(company_id))
    c.info = {**c.info, "askedAt": now.isoformat()}
    await db.commit()
    for account, period in jobs:
        if not await _account(db, q, service, key, account, period, now, res):
            return


async def _account(db: AsyncSession, q: Any, service: str, key: Optional[str], account: dict[str, Any], period: tuple, now: datetime, res: SyncResult) -> bool:
    """The statement of one account. False — the bank is not to be asked further now."""
    since, till, end = period
    mine = lambda a: (a["iban"], a["currency"]) == (account["iban"], account["currency"])  # noqa: E731
    problem, answer = None, banks.Statement()
    try:
        if not key:
            raise banks.BankError(modules.UNREADABLE)
        answer = await banks.statement(service, key, account, since, till)
    except banks.BankError as e:
        problem = e

    c = (await db.execute(q)).scalar_one_or_none()
    accounts = banks.accounts_of(c.info) if c else []
    if not any(mine(a) for a in accounts):
        # disconnected or changed while the bank was answering
        await db.commit()
        return False
    c.asked_at = utcnow()
    if problem:
        c.error = c.error if problem.wait else problem.error
        await db.commit()
        return False
    added = await _load(db, c, account["iban"], answer.items, res)
    state = {k: v for k, v in next(a for a in accounts if mine(a)).items() if k != "part"}
    state["askedAt"] = now.isoformat()
    if answer.rest and answer.rest > since:
        state["part"] = {"from": since.isoformat(), "to": answer.rest.isoformat(), "end": end.isoformat()}
    else:
        state["till"] = end.isoformat()
    if answer.balance is not None and (service == "privat" or (end >= now and till == end)):
        state["balance"] = float(answer.balance)
    c.info = {"accounts": [state if mine(a) else a for a in accounts], "askedAt": c.info.get("askedAt")}
    c.error = None
    await db.commit()
    await _allocate_new(db, added, res)
    return True


async def _connected(db: AsyncSession) -> list[MoneyConnections]:
    on = [b for b in bank.BANKS if await modules.switched_on(db, b)]
    return list((await db.execute(select(MoneyConnections).where(MoneyConnections.service.in_(on)))).scalars())


async def sync(db: AsyncSession) -> SyncResult:
    """«Оновити»."""
    if not [b for b in bank.BANKS if await modules.switched_on(db, b)]:
        raise conflict("Виписки банків вимкнено")
    res = SyncResult()
    for company_id, service in [(c.company_id, c.service) for c in await _connected(db)]:
        await ask(db, company_id, service, MINUTE if service == "mono" else timedelta(seconds=10), res)
    return res


async def poll(db: AsyncSession) -> None:
    """The step of the worker; the statement of the past days is loaded a period a minute."""
    usual, now = timedelta(minutes=(await rules_of(db)).poll_minutes), utcnow()
    jobs = []
    for c in await _connected(db):
        behind = any(
            a.get("part") or not a.get("till") or aware(datetime.fromisoformat(a["till"])) < now - timedelta(days=2)
            for a in banks.accounts_of(c.info)
        )
        jobs.append((c.company_id, c.service, MINUTE if behind and not c.error else usual))
    for company_id, service, every in jobs:
        await ask(db, company_id, service, every, SyncResult())
