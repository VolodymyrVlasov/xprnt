"""«Банк»: operations of the statements, whom they pay for, payouts of LiqPay and monopay.

The system and a person allocate through the same function, so a transfer never pays twice. The requests to the banks
are in banks.py, when they are made — in bank_feed.py. The rules are those of admin-v2 mocks/moneyStore.ts.
"""
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Any, Iterable, Optional

from sqlalchemy import ColumnElement, String, cast, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.bank import BankAllocations, BankOperations
from src.models.merged import SuperOrderPayments, SuperOrders
from src.models.money import MoneyConnections
from src.models.order import OrderPayments, Orders
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.bank import (
    AllocateItem, Allocation, AllocationView, BankAccount, Hint, IncomeInput, OperationPage, OperationRow, OperationView, Payout, PayoutPayment,
    PreparedRefund, RefundInput, Target,
)
from src.services import banks, merged, terms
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

@dataclass(frozen=True)
class Debt:
    target: str
    id: uuid.UUID | str
    number: str
    client: str
    created_at: datetime
    company_id: uuid.UUID
    due: Decimal
    # may be paid in parts: a contract or an invoice of a super-order
    parts: bool
    invoice: Optional[str] = None


@dataclass(frozen=True)
class Typed:
    target: str
    id: uuid.UUID | str
    number: str
    company_id: uuid.UUID
    amount: Decimal


class Debts:
    """Unpaid orders, invoices of super-orders and transfers entered by hand: what an operation may be for."""

    def __init__(self, orders: list["Debt"], inside: dict[str, str], typed: list["Typed"]):
        """`inside` — orders of super-orders: their money goes to the invoice of the document."""
        self.orders = orders
        by = {o.number: o for o in orders}
        self.by_number = {**{n: by[s] for n, s in inside.items() if s in by}, **by, **{o.invoice: o for o in orders if o.invoice}}
        self.typed = typed

    @classmethod
    async def load(cls, db: AsyncSession) -> "Debts":
        due = (Orders.total - RECEIVED).label("due")
        client = func.coalesce(func.nullif(Orders.payer_name, ""), Orders.contact_name).label("client")
        q = select(Orders.id, Orders.number, client, Orders.created_at, Orders.company_id, due, func.coalesce(Orders.payer_id, Orders.contact_id).label("buyer"))
        q = q.where(Orders.payment_status == "pending", Orders.super_order.is_(None), Orders.status.not_in(DEAD), Orders.reprint.is_(None), Orders.total - RECEIVED > 0)
        found = (await db.execute(q.order_by(Orders.created_at))).all()
        under = await terms.valid(db, {o.buyer for o in found})
        orders = [Debt("order", o.id, o.number, o.client, o.created_at, o.company_id, cents(o.due), terms.on_contract(under.get(o.buyer))) for o in found]
        docs = {s.number: s for s in (await db.execute(select(SuperOrders).where(SuperOrders.invoice_number.is_not(None)))).scalars()}
        money = await merged.sums(db, docs)
        for n, s in docs.items():
            if money[n].due > 0:
                company = uuid.UUID(s.invoice["companyId"])
                orders.append(Debt("merged", n, n, s.payer_name, s.created_at, company, money[n].due, True, s.invoice_number))
        inside = {o.number: n for n, m in money.items() for o in m.orders if o.payment_status != "paid"}
        q = select(OrderPayments, Orders.number).join(Orders, Orders.id == OrderPayments.order_id)
        q = q.where(OrderPayments.method == "bank", OrderPayments.operation_id.is_(None), OrderPayments.canceled.is_(None), Orders.status.not_in(DEAD))
        q = q.where(OrderPayments.super_payment_id.is_(None))
        typed = [Typed("order", p.order_id, number, p.company_id, cents(p.amount)) for p, number in (await db.execute(q.order_by(OrderPayments.at))).tuples() if p.posting["manual"]]
        p = SuperOrderPayments
        q = select(p).where(p.method == "bank", p.operation_id.is_(None), p.canceled.is_(None)).order_by(p.at)
        typed += [Typed("merged", x.super_order, x.super_order, x.company_id, cents(x.amount)) for x in (await db.execute(q)).scalars() if x.posting["manual"]]
        return cls(orders, inside, typed)

    def hint(self, op: BankOperations) -> Optional[Hint]:
        """What the operation probably pays for: a person confirms it."""
        # money in a currency is put to an order by a person, without a guess
        if op.state != "new" or (op.currency or "UAH") != "UAH":
            return None
        left = cents(op.left)
        hint = lambda o, why: Hint(target=o.target, id=o.id, number=o.number, due=o.due, why=why)  # noqa: E731
        for n in numbers_in(op.purpose):
            if o := self.by_number.get(n):
                due = cents(o.due)
                short = f"менше за борг на {money_text(due - left)}" if left < due and not o.parts else "номер у призначенні"
                return hint(o, "інша компанія" if o.company_id != op.company_id else short)
        for p in self.typed:
            if p.company_id == op.company_id and p.amount == left:
                return Hint(target=p.target, id=p.id, number=p.number, due=0, why="внесено вручну")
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
            words = (o.number, o.invoice or "", o.client, f"{cents(o.due):.2f}", money_text(o.due))
            if need and not any(need in w.lower().replace("\u00a0", " ") for w in words):
                continue
            found.append(Target(target=o.target, id=o.id, number=o.number, client=o.client, created_at=aware(o.created_at), due=o.due, same=cents(o.due) == left))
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
    keys = ("id", "external_id", "company_id", "bank", "account", "document_no", "party", "party_code", "purpose", "amount", "currency", "foreign_amount", "kind", "manual", "state", "left")
    payout = await payout_of(db, op, accounts)
    return {
        **{k: getattr(op, k) for k in keys}, "at": aware(op.at), "company_name": short_name(companies[op.company_id]),
        "allocations": [
            Allocation(
                target="merged" if a.super_order else "order", id=a.super_order or a.order_id, number=a.number, amount=a.amount,
                payment_id=a.super_payment_id or a.payment_id, posting=a.posting,
            )
            for a in op.allocations
        ],
        "refunds": [PreparedRefund(**r) for r in op.refunds],
        "hint": debts.hint(op) if debts else None, "payout": payout,
    }


async def operation_view(db: AsyncSession, op: BankOperations) -> OperationView:
    companies = {c.id: c for c in await own_companies(db)}
    values = await _values(db, op, companies, await Debts.load(db) if op.state == "new" else None, await payout_accounts(db))
    q = select(Orders).where(Orders.id.in_([a.order_id for a in op.allocations if a.order_id]))
    orders = {o.id: o for o in (await db.execute(q)).scalars()}
    docs = {s.number: s for s in await merged.by_numbers(db, [a.super_order for a in op.allocations if a.super_order])}
    views = []
    for a in values["allocations"]:
        if o := orders.get(a.id):
            views.append(AllocationView(allocation=a, contact=o.contact_name, status=o.status, total=o.total))
        else:
            s = docs[a.id]
            views.append(AllocationView(allocation=a, contact=s.payer_name, total=s.invoice["amount"] if s.invoice else a.amount))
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
                left: dict[str, float] = {}
                for a in banks.accounts_of(c.info):
                    left[a["currency"]] = round(left.get(a["currency"], 0) + float(a.get("balance") or 0), 2)
                # in and out are hryvnia, the money of a currency by its equivalent
                row.sums = {"in": float(i), "out": float(o), "balance": left.pop("UAH", 0)}
                if left:
                    row.sums["foreign"] = [{"currency": k, "balance": v} for k, v in left.items()]
            out.append(row)
    return out


# ---------------------------------------------------------------- allocation

Goal = Orders | SuperOrders


async def _goals(db: AsyncSession, refs: Iterable[str]) -> dict[str, Goal]:
    """What the money is for: an order, or the super-order it is in. By id, by number, by the number of the invoice.

    Locked till the commit, always in one order: the orders by id, then the documents by number. So two transfers never
    wait for each other.
    """
    refs = list(refs)
    numbers = {n: n for n in (await db.execute(select(SuperOrders.number).where(SuperOrders.number.in_(refs)))).scalars()}
    q = select(SuperOrders.invoice_number, SuperOrders.number).where(SuperOrders.invoice_number.in_(refs))
    numbers |= dict((await db.execute(q)).tuples().all())
    ids: dict[str, uuid.UUID] = {}
    for ref in refs:
        if ref in numbers:
            continue
        try:
            ids[ref] = uuid.UUID(ref)
        except ValueError:
            if found := (await db.execute(select(Orders.id).where(Orders.number == ref))).scalar_one_or_none():
                ids[ref] = found
    # an order inside a document: the whole document is needed
    inside = dict((await db.execute(select(Orders.id, Orders.super_order).where(Orders.id.in_(list(ids.values())), Orders.super_order.is_not(None)))).tuples().all())
    wanted = {*numbers.values(), *inside.values()}
    more = (await db.execute(select(Orders.id).where(Orders.super_order.in_(wanted)))).scalars().all() if wanted else []
    by = {o.id: o for o in await merged.lock_orders(db, {*ids.values(), *more})}
    docs = {n: await merged.lock_doc(db, n) for n in sorted(wanted)}
    now = {i for n in docs for i in await merged.order_ids(db, n)}
    if not now <= set(by) or any(by[i].super_order != inside.get(i) for i in ids.values() if i in by):
        raise conflict(merged.CHANGED)
    out: dict[str, Goal] = {ref: docs[n] for ref, n in numbers.items()}
    for ref, i in ids.items():
        if o := by.get(i):
            # an order paid on its own has nothing to do with the invoice
            out[ref] = docs[o.super_order] if o.super_order and o.payment_status != "paid" else o
    return out


async def _received(db: AsyncSession, o: Orders) -> Decimal:
    q = select(func.coalesce(func.sum(OrderPayments.amount), 0)).where(OrderPayments.order_id == o.id, OrderPayments.canceled.is_(None))
    return cents((await db.execute(q)).scalar_one()) + cents(o.baf_paid or 0)


async def _due(db: AsyncSession, x: Goal) -> Decimal:
    if isinstance(x, SuperOrders):
        return await merged.due_of(db, x)
    return max(ZERO, cents(x.total) - await _received(db, x))


async def _typed(db: AsyncSession, x: Goal, amount: Decimal) -> Optional[OrderPayments | SuperOrderPayments]:
    """Entered by hand before the statement had it."""
    if not isinstance(x, SuperOrders):
        return await typed_transfer(db, x.id, amount)
    p = SuperOrderPayments
    q = select(p).where(p.super_order == x.number, p.method == "bank", p.canceled.is_(None), p.operation_id.is_(None), p.amount == amount)
    found = (await db.execute(q.order_by(p.at).execution_options(populate_existing=True))).scalars()
    return next((x for x in found if x.posting["manual"]), None)


async def _confirm(db: AsyncSession, op: BankOperations, p: OrderPayments | SuperOrderPayments) -> None:
    """The operation proves the payment instead of paying again."""
    p.operation_id = op.id
    parts = [p] if isinstance(p, OrderPayments) else (await db.execute(select(OrderPayments).where(OrderPayments.super_payment_id == p.id))).scalars()
    for x in parts:
        x.operation_id, x.confirmed_at = op.id, utcnow()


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
    found = await _goals(db, [i.id for i in items])
    plan: list[tuple[Goal, Decimal, Optional[OrderPayments | SuperOrderPayments]]] = []
    for i, amount in zip(items, amounts):
        x = found.get(i.id)
        if not x or (isinstance(x, Orders) and x.status in DEAD):
            raise missing(NO_ORDER)
        if any(y is x for y, _, _ in plan):
            raise bad(f"{x.number} вибрано двічі")
        known, due = await _typed(db, x, amount), await _due(db, x)
        if not known and amount > due:
            if isinstance(x, SuperOrders) and not x.invoice:
                raise conflict(f"{x.number}: спершу виставте рахунок")
            raise bad(f"{x.number}: до сплати {money_text(due)}" if due > 0 else f"{x.number} вже оплачено")
        plan.append((x, amount, known))
    for x, amount, p in plan:
        whole, proof = isinstance(x, SuperOrders), op.document_no or op.external_id
        if p:
            await _confirm(db, op, p)
        elif whole:
            p = await merged.credit(db, who, x, "bank", amount, aware(op.at), None, proof, op.id, op.company_id)
        else:
            p = await credit(db, who, x, "bank", amount, aware(op.at), proof, op.id, op.company_id)
        op.allocations.append(BankAllocations(
            id=uuid.uuid4(), position=len(op.allocations), number=x.number, amount=amount, posting=posting_of(who),
            **({"super_order": x.number, "super_payment_id": p.id} if whole else {"order_id": x.id, "payment_id": p.id}),
        ))
    settle(op)
    await db.flush()


async def by_number(db: AsyncSession, who: Users, op: BankOperations) -> bool:
    """Only an exact number of an order or of an invoice of the same company; the rest of the money waits as an
    overpayment. Without commit."""
    done = False
    if (op.currency or "UAH") != "UAH":
        return done
    for n in numbers_in(op.purpose):
        x, left = (await _goals(db, [n])).get(n), left_of(op)
        if not x or left <= 0 or any(a.number == x.number for a in op.allocations):
            continue
        if isinstance(x, SuperOrders):
            company, parts = x.invoice and uuid.UUID(x.invoice["companyId"]), True
        else:
            if x.status in DEAD:
                continue
            company, parts = x.company_id, terms.on_contract(await terms.valid_of(db, terms.buyer_of(x)))
        if company != op.company_id:
            continue
        due, known = await _due(db, x), await _typed(db, x, left)
        # a short transfer waits for a person, unless the buyer may pay in parts
        if not known and (due <= 0 or (left < due and not parts)):
            continue
        await allocate(db, who, op, [AllocateItem(id=n, amount=left if known else min(left, due))])
        done = True
    return done


async def unallocate(db: AsyncSession, who: Users, op: BankOperations, reason: str) -> None:
    """Without commit."""
    if not op.allocations:
        raise conflict("Оплату ще не рознесено")
    if not reason:
        raise bad("Вкажіть причину")
    alone = {a.order_id for a in op.allocations if a.order_id}
    numbers = sorted({a.super_order for a in op.allocations if a.super_order})
    more = (await db.execute(select(Orders.id).where(Orders.super_order.in_(numbers)))).scalars().all() if numbers else []
    orders = {o.id: o for o in await merged.lock_orders(db, {*alone, *more})}
    docs = {n: await merged.lock_doc(db, n) for n in numbers}
    whole = [a.super_payment_id for a in op.allocations if a.super_payment_id]
    payments = {p.id: p for a in op.allocations if a.payment_id and (p := await db.get(OrderPayments, a.payment_id, populate_existing=True))}
    parts = (await db.execute(select(OrderPayments.id).where(OrderPayments.super_payment_id.in_(whole)))).scalars().all() if whole else []
    if await refunds_of(db, [*payments, *parts]):
        raise conflict("За цією оплатою вже є повернення")
    for a in op.allocations:
        if a.super_order:
            p = await db.get(SuperOrderPayments, a.super_payment_id, populate_existing=True)
            await merged.cancel(db, who, docs[a.super_order], p, reason, from_bank=True)
        else:
            await cancel_payment(db, who, orders[a.order_id], payments[a.payment_id], reason, from_bank=True)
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


