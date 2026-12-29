"""«Банк»: operations of the statements, whom they pay for, payouts of LiqPay and monopay.

The system and a person allocate through the same function, so a transfer never pays twice. The requests to the banks
are in banks.py, when they are made — in bank_feed.py. The rules are those of admin-v2 mocks/moneyStore.ts.
"""
import re
import uuid
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Any, Iterable, Optional

from sqlalchemy import ColumnElement, String, cast, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.bank import BankAllocations, BankOperations
from src.models.money import MoneyConnections
from src.models.order import OrderPayments, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.bank import (
    AllocateItem, Allocation, AllocationView, BankAccount, Hint, IncomeInput, OperationPage, OperationRow, OperationView, Payout, PayoutPayment,
    PreparedRefund, RefundInput, Target,
)
from src.services.access import aware, utcnow
from src.services.bank_rules import PAID_BY, PARTY, fee_in, numbers_in, party_key, payout_day
from src.services.cash import RECEIVED, count, like, page_of
from src.services.order_base import NO_ORDER, cents, money_text, own_companies, short_name, split_sum
from src.services.order_journal import _day, _list
from src.services.order_money import cancel_payment, credit, posting_of, refunds_of, typed_transfer
from src.services.order_states import DEAD
from src.services.staff import KYIV, bad, conflict, missing, today

ZERO = Decimal(0)
NOT_INCOME = "Це не надходження від клієнта"
BANKS = ("privat", "mono")


def left_of(op: BankOperations) -> Decimal:
    """Not allocated and not returned."""
    if op.amount <= 0:
        return ZERO
    spent = [a.amount for a in op.allocations] + [r["amount"] for r in op.refunds]
    return cents(op.amount) - sum((cents(x) for x in spent), ZERO)


def settle(op: BankOperations) -> None:
    """Keeps what the filters look at."""
    op.left = left_of(op)
    op.state = op.kind if op.kind != "income" else "done" if op.left <= 0 else "over" if op.allocations else "new"
    op.by_hand = bool(op.manual) or any(a.posting["manual"] for a in op.allocations)


async def locked(db: AsyncSession, op_id: uuid.UUID) -> BankOperations:
    q = select(BankOperations).where(BankOperations.id == op_id).with_for_update().execution_options(populate_existing=True)
    op = (await db.execute(q)).scalar_one_or_none()
    if not op:
        raise missing("Операцію не знайдено")
    return op


# ---------------------------------------------------------------- unpaid orders

class Debts:
    """Unpaid orders and transfers entered by hand: what an operation may be for."""

    def __init__(self, orders: list[Any], typed: list[OrderPayments]):
        self.orders = orders
        self.by_number = {o.number: o for o in orders}
        self.typed = typed

    @classmethod
    async def load(cls, db: AsyncSession) -> "Debts":
        due = (Orders.total - RECEIVED).label("due")
        client = func.coalesce(func.nullif(Orders.payer_name, ""), Orders.contact_name).label("client")
        q = select(Orders.id, Orders.number, client, Orders.created_at, Orders.company_id, due)
        q = q.where(Orders.payment_status == "pending", Orders.status.not_in(DEAD), Orders.reprint.is_(None), Orders.total - RECEIVED > 0)
        orders = list((await db.execute(q.order_by(Orders.created_at))).all())
        q = select(OrderPayments, Orders.number).join(Orders, Orders.id == OrderPayments.order_id)
        q = q.where(OrderPayments.method == "bank", OrderPayments.operation_id.is_(None), OrderPayments.canceled.is_(None), Orders.status.not_in(DEAD))
        typed = [(p, number) for p, number in (await db.execute(q.order_by(OrderPayments.at))).tuples() if p.posting["manual"]]
        return cls(orders, typed)

    def hint(self, op: BankOperations) -> Optional[Hint]:
        """What the operation probably pays for: a person confirms it."""
        if op.state != "new":
            return None
        left = cents(op.left)
        hint = lambda o, why: Hint(id=o.id, number=o.number, due=o.due, why=why)  # noqa: E731
        for n in numbers_in(op.purpose):
            if o := self.by_number.get(n):
                due = cents(o.due)
                short = f"менше за борг на {money_text(due - left)}" if left < due else "номер у призначенні"
                return hint(o, "інша компанія" if o.company_id != op.company_id else short)
        for p, number in self.typed:
            if p.company_id == op.company_id and cents(p.amount) == left:
                return Hint(id=p.order_id, number=number, due=0, why="внесено вручну")
        own = [o for o in self.orders if party_key(o.client) == party_key(op.party)]
        same = [o for o in self.orders if cents(o.due) == left]
        exact = next((o for o in own if cents(o.due) == left), same[0] if len(same) == 1 else None)
        if exact:
            return hint(exact, "сума збігається")
        return hint(own[0], f"той самий платник · {len(own)}" if len(own) > 1 else "той самий платник") if own else None

    def targets(self, op: Optional[BankOperations], text: str) -> list[Target]:
        """The same payer and the same sum first."""
        need = text.strip().lower()
        left = cents(op.left) if op else None
        found = []
        for o in self.orders:
            words = (o.number, o.client, f"{cents(o.due):.2f}", money_text(o.due))
            if need and not any(need in w.lower().replace("\u00a0", " ") for w in words):
                continue
            found.append(Target(id=o.id, number=o.number, client=o.client, created_at=aware(o.created_at), due=o.due, same=cents(o.due) == left))
        mine = lambda t: bool(op) and party_key(t.client) == party_key(op.party)  # noqa: E731
        return sorted(found, key=lambda t: (not mine(t), not t.same, t.created_at))


# ---------------------------------------------------------------- payouts of LiqPay and monopay

async def payout_accounts(db: AsyncSession) -> dict[tuple[uuid.UUID, str], str]:
    """(company, service) → the bank it pays out to."""
    q = select(MoneyConnections).where(MoneyConnections.service.in_(tuple(PARTY)))
    return {(c.company_id, c.service): c.account for c in (await db.execute(q)).scalars() if c.account}


def payout_service(accounts: dict, company_id: uuid.UUID, bank: str, party: str, purpose: str, amount: Decimal) -> Optional[str]:
    """Whose payout it is: the service has to pay to the very account it is tied to."""
    if amount <= 0:
        return None
    return next((s for s, words in PARTY.items() if accounts.get((company_id, s)) == bank and words.search(f"{party} {purpose}")), None)


async def payout_of(db: AsyncSession, op: BankOperations, accounts: dict) -> Optional[Payout]:
    """The payments it is for; the fee is taken from the statement, else it is what is missing in the payout."""
    service = payout_service(accounts, op.company_id, op.bank, op.party, op.purpose, op.amount) if op.kind == "payout" else None
    if not service:
        return None
    day = payout_day(op.purpose, op.at)
    start = datetime.combine(day, time(), KYIV).astimezone(timezone.utc)
    end = datetime.combine(day + timedelta(days=1), time(), KYIV).astimezone(timezone.utc)
    client = func.coalesce(func.nullif(Orders.payer_name, ""), Orders.contact_name)
    q = select(OrderPayments, Orders.number, client).join(Orders, Orders.id == OrderPayments.order_id).where(
        OrderPayments.company_id == op.company_id, OrderPayments.canceled.is_(None), OrderPayments.method.in_(PAID_BY[service]),
        OrderPayments.at >= start, OrderPayments.at < end,
    )
    found = (await db.execute(q.order_by(OrderPayments.at, OrderPayments.number))).tuples().all()
    amounts = [cents(p.amount) for p, _, _ in found]
    gross, amount = sum(amounts, ZERO), cents(op.amount)
    fee = fee_in(op.purpose)
    fee = max(ZERO, gross - amount) if fee is None else fee
    return Payout(
        service=service, day=day, count=len(found), gross=gross, fee=fee, gap=amount + fee - gross,
        payments=[
            PayoutPayment(id=p.id, number=p.number, order_number=number, client=name, method=p.method, at=aware(p.at), amount=p.amount, fee=part)
            for (p, number, name), part in zip(found, split_sum(fee, amounts))
        ],
    )


async def paid_out(db: AsyncSession, p: OrderPayments) -> Optional[dict[str, Any]]:
    """The payout that has brought this payment to the account."""
    if p.method not in ("card", *PARTY) or p.canceled:
        return None
    accounts = await payout_accounts(db)
    q = select(BankOperations).where(
        BankOperations.kind == "payout", BankOperations.company_id == p.company_id, BankOperations.at >= p.at, BankOperations.at < aware(p.at) + timedelta(days=14)
    )
    for op in (await db.execute(q.order_by(BankOperations.at))).scalars().all():
        payout = await payout_of(db, op, accounts)
        mine = next((x for x in payout.payments if x.id == p.id), None) if payout else None
        if mine:
            return {"operationId": str(op.id), "at": aware(op.at).isoformat(), "fee": mine.fee}
    return None


# ---------------------------------------------------------------- what the section shows

async def _values(db: AsyncSession, op: BankOperations, companies: dict, debts: Optional[Debts], accounts: dict) -> dict[str, Any]:
    keys = ("id", "external_id", "company_id", "bank", "account", "document_no", "party", "party_code", "purpose", "amount", "kind", "manual", "state", "left")
    payout = await payout_of(db, op, accounts)
    return {
        **{k: getattr(op, k) for k in keys}, "at": aware(op.at), "company_name": short_name(companies[op.company_id]),
        "allocations": [Allocation(id=a.order_id, number=a.number, amount=a.amount, payment_id=a.payment_id, posting=a.posting) for a in op.allocations],
        "refunds": [PreparedRefund(**r) for r in op.refunds],
        "hint": debts.hint(op) if debts else None, "payout": payout,
    }


async def operation_view(db: AsyncSession, op: BankOperations) -> OperationView:
    companies = {c.id: c for c in await own_companies(db)}
    values = await _values(db, op, companies, await Debts.load(db) if op.state == "new" else None, await payout_accounts(db))
    q = select(Orders).where(Orders.id.in_([a.order_id for a in op.allocations]))
    orders = {o.id: o for o in (await db.execute(q)).scalars()}
    views = [
        AllocationView(allocation=a, contact=orders[a.id].contact_name, status=orders[a.id].status, total=orders[a.id].total)
        for a in values["allocations"]
    ]
    return OperationView(**values, targets=views)


def _amount(q: Any, name: str) -> Optional[Decimal]:
    try:
        return cents(q[name]) if q.get(name) else None
    except (ArithmeticError, ValueError):
        raise bad("Перевірте суму")


async def operations(db: AsyncSession, q: Any, cursor: int, limit: int) -> OperationPage:
    op = BankOperations
    where: list[ColumnElement[bool]] = []
    if since := _day(q.get("from")):
        where.append(op.at >= since)
    if till := _day(q.get("to"), end=True):
        where.append(op.at < till)
    if "accounts" in q:
        # «company:bank»
        where.append((cast(op.company_id, String) + ":" + op.bank).in_([y for x in _list(q, "accounts") for y in (x, x.replace("-", ""))]))
    if (least := _amount(q, "min")) is not None:
        where.append(func.abs(op.amount) >= least)
    if (most := _amount(q, "max")) is not None:
        where.append(func.abs(op.amount) <= most)
    if "states" in q:
        where.append(op.state.in_(_list(q, "states")))
    if "by" in q:
        where.append(op.by_hand.in_([x == "manual" for x in _list(q, "by")]))
    tab = q.get("tab")
    if tab == "new":
        where.append(op.state.in_(("new", "over")))
    elif tab in ("in", "out"):
        where.append(op.amount > 0 if tab == "in" else op.amount < 0)
    if text := q.get("q", "").strip():
        ordered = select(BankAllocations.operation_id).where(like(BankAllocations.number, text))
        amount = like(cast(func.abs(op.amount), String), re.sub(r"\s", "", text).replace(",", "."))
        where.append(or_(like(op.party, text), like(op.purpose, text), like(op.document_no, text), amount, op.id.in_(ordered)))
    query = select(op).where(*where)
    found = list((await db.execute(query.order_by(op.at.desc(), op.id).offset(cursor).limit(limit))).scalars())
    companies = {c.id: c for c in await own_companies(db)}
    accounts = await payout_accounts(db)
    debts = await Debts.load(db) if any(x.state == "new" for x in found) else None
    items = [OperationRow(**await _values(db, x, companies, debts, accounts)) for x in found]
    return OperationPage(**page_of(items, await count(db, query), cursor))


async def new_count(db: AsyncSession) -> int:
    return (await db.execute(select(func.count()).select_from(BankOperations).where(BankOperations.state.in_(("new", "over"))))).scalar_one()


async def targets(db: AsyncSession, op_id: Optional[uuid.UUID], text: str) -> list[Target]:
    op = await db.get(BankOperations, op_id) if op_id else None
    return (await Debts.load(db)).targets(op, text)[:30]


async def accounts(db: AsyncSession, admin: bool) -> list[BankAccount]:
    """Connected accounts; the sums (today in and out, the balance) are only for the admin."""
    connected = {(c.company_id, c.service): c for c in (await db.execute(select(MoneyConnections).where(MoneyConnections.service.in_(BANKS)))).scalars()}
    op, start = BankOperations, _day(today().isoformat())
    moved: dict[tuple[uuid.UUID, str], tuple[Decimal, Decimal]] = {}
    if admin:
        got = func.coalesce(func.sum(op.amount).filter(op.amount > 0), 0)
        gone = func.coalesce(func.sum(op.amount).filter(op.amount < 0), 0)
        q = select(op.company_id, op.bank, got, gone).where(op.at >= start).group_by(op.company_id, op.bank)
        moved = {(c, b): (i, o) for c, b, i, o in (await db.execute(q)).tuples()}
    out = []
    for company in await own_companies(db):
        for bank in BANKS:
            c = connected.get((company.id, bank))
            if not c:
                continue
            row = BankAccount(id=f"{company.id}:{bank}", company_id=company.id, company=short_name(company), bank=bank, account=c.name)
            if admin:
                i, o = moved.get((company.id, bank), (0, 0))
                row.sums = {"in": float(i), "out": float(o), "balance": float(c.info.get("balance") or 0)}
            out.append(row)
    return out


# ---------------------------------------------------------------- allocation

async def _orders(db: AsyncSession, refs: Iterable[str]) -> dict[str, Orders]:
    """Locked till the commit, always in one order: two transfers never wait for each other."""
    ids: dict[str, uuid.UUID] = {}
    for ref in refs:
        try:
            ids[ref] = uuid.UUID(ref)
        except ValueError:
            if found := (await db.execute(select(Orders.id).where(Orders.number == ref))).scalar_one_or_none():
                ids[ref] = found
    q = select(Orders).where(Orders.id.in_(list(ids.values()))).order_by(Orders.id)
    rows = (await db.execute(q.with_for_update(key_share=True).execution_options(populate_existing=True))).scalars()
    by = {o.id: o for o in rows}
    return {ref: by[i] for ref, i in ids.items() if i in by}


async def _received(db: AsyncSession, o: Orders) -> Decimal:
    q = select(func.coalesce(func.sum(OrderPayments.amount), 0)).where(OrderPayments.order_id == o.id, OrderPayments.canceled.is_(None))
    return cents((await db.execute(q)).scalar_one())


async def allocate(db: AsyncSession, who: Users, op: BankOperations, items: list[AllocateItem]) -> None:
    """`op` is locked. Everything is checked before anything is written. Without commit."""
    if op.kind != "income":
        raise conflict(NOT_INCOME)
    if not items:
        raise bad("Виберіть замовлення")
    amounts = [cents(i.amount) for i in items]
    if any(a <= 0 for a in amounts):
        raise bad("Вкажіть суму")
    if len({i.id for i in items}) != len(items):
        raise bad("Замовлення вибрано двічі")
    if sum(amounts, ZERO) > left_of(op):
        raise bad(f"Нерознесено лише {money_text(left_of(op))}")
    found = await _orders(db, [i.id for i in items])
    plan: list[tuple[Orders, Decimal, Optional[OrderPayments]]] = []
    for i, amount in zip(items, amounts):
        o = found.get(i.id)
        if not o or o.status in DEAD:
            raise missing(NO_ORDER)
        if any(x is o for x, _, _ in plan):
            raise bad(f"{o.number} вибрано двічі")
        known = await typed_transfer(db, o.id, amount)
        due = max(ZERO, cents(o.total) - await _received(db, o))
        if not known and amount > due:
            raise bad(f"{o.number}: до сплати {money_text(due)}" if due > 0 else f"{o.number} вже оплачено")
        plan.append((o, amount, known))
    for o, amount, p in plan:
        if p:
            p.operation_id, p.confirmed_at = op.id, utcnow()
        else:
            p = await credit(db, who, o, "bank", amount, aware(op.at), op.document_no or op.external_id, op.id, op.company_id)
        op.allocations.append(BankAllocations(
            id=uuid.uuid4(), position=len(op.allocations), order_id=o.id, number=o.number, amount=amount, payment_id=p.id, posting=posting_of(who)
        ))
    settle(op)
    await db.flush()


async def by_number(db: AsyncSession, who: Users, op: BankOperations) -> bool:
    """Only an exact number of an order of the same company; the rest of the money waits as an overpayment. Without commit."""
    done = False
    for n in numbers_in(op.purpose):
        o = (await _orders(db, [n])).get(n)
        left = left_of(op)
        if not o or left <= 0 or o.company_id != op.company_id or o.status in DEAD or any(a.order_id == o.id for a in op.allocations):
            continue
        due = cents(o.total) - await _received(db, o)
        known = await typed_transfer(db, o.id, left)
        # a short transfer waits for a person
        if not known and (due <= 0 or left < due):
            continue
        await allocate(db, who, op, [AllocateItem(id=str(o.id), amount=left if known else due)])
        done = True
    return done


async def unallocate(db: AsyncSession, who: Users, op: BankOperations, reason: str) -> None:
    """Without commit."""
    if not op.allocations:
        raise conflict("Оплату ще не рознесено")
    if not reason:
        raise bad("Вкажіть причину")
    orders = await _orders(db, [str(a.order_id) for a in op.allocations])
    payments = {p.id: p for a in op.allocations if (p := await db.get(OrderPayments, a.payment_id, populate_existing=True))}
    if await refunds_of(db, payments):
        raise conflict("За цією оплатою вже є повернення")
    for a in op.allocations:
        await cancel_payment(db, who, orders[str(a.order_id)], payments[a.payment_id], reason, from_bank=True)
    op.allocations.clear()
    settle(op)


def prepare_refund(who: Users, op: BankOperations, b: RefundInput) -> None:
    """A draft of the payment in the bank: a person signs it there."""
    if op.kind != "income":
        raise conflict(NOT_INCOME)
    amount, left = cents(b.amount), left_of(op)
    if amount <= 0:
        raise bad("Вкажіть суму")
    if amount > left:
        raise bad(f"Повернути можна до {money_text(left)}")
    if not b.purpose:
        raise bad("Вкажіть призначення")
    row = {"amount": float(amount), "iban": b.iban, "purpose": b.purpose, "reason": b.reason, "posting": posting_of(who, b.reason)}
    op.refunds = [*op.refunds, row]
    settle(op)


async def add_income(db: AsyncSession, who: Users, b: IncomeInput) -> BankOperations:
    """«Внести надходження»: the statement does not have it yet, or the bank is not connected."""
    external = f"manual-{b.key or uuid.uuid4()}"
    same = select(BankOperations).where(BankOperations.external_id == external)
    if found := (await db.execute(same)).scalar_one_or_none():
        return found
    amount = cents(b.amount)
    if not b.document_no:
        raise bad("Вкажіть номер документа")
    if amount <= 0:
        raise bad("Вкажіть суму")
    if b.at > utcnow() + timedelta(minutes=5):
        raise bad("Дата зарахування ще не настала")
    if not await db.get(OwnCompanies, b.company_id):
        raise missing("Компанію не знайдено")
    twin = select(BankOperations.id).where(
        BankOperations.company_id == b.company_id, BankOperations.document_no == b.document_no, BankOperations.amount == amount, BankOperations.kind == "income"
    )
    if (await db.execute(twin.limit(1))).first():
        raise conflict(f"Документ № {b.document_no} на {money_text(amount)} уже є в «Банку»")
    c = await db.get(MoneyConnections, (b.company_id, b.service, ""))
    op = BankOperations(
        id=uuid.uuid4(), external_id=external, company_id=b.company_id, bank=b.service, account=c.name if c else "", document_no=b.document_no,
        at=b.at, party=b.party or "—", purpose="Внесено вручну", amount=amount, kind="income", manual=posting_of(who), refunds=[], allocations=[],
    )
    settle(op)
    db.add(op)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise conflict("Надходження вже внесено. Оновіть сторінку")
    await allocate(db, who, op, [AllocateItem(id=b.target_id, amount=b.amount)])
    await db.commit()
    return op


