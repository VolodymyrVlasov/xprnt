"""«Друковані форми» of an order: what the sheets are filled with. No file is kept, only the number and the date."""
import hashlib
import json
import re
import uuid
from datetime import date
from decimal import Decimal
from typing import Any, Iterable, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.client import ClientCompanies, Contacts
from src.models.merged import SuperOrderEvents, SuperOrders
from src.models.money import PaymentRefunds
from src.models.order import IssuedForms, OrderPayments, Orders
from src.models.staff import Branches, OwnCompanies
from src.models.user import Users
from src.schemas.order import DocRow, IssuedInput
from src.services.own_companies import by_preference
from src.services import queue, terms
from src.services.access import aware, full_name, utcnow
from src.services.clients import phone_of
from src.services.order_money import baf_refunds
from src.services.order_base import cents, day_text, forbidden, log, order_to_write, own_companies, sees_prices, short_name, split_sum
from src.services.order_states import stage
from src.services.staff import KYIV, all_branches, bad, full_address, missing

LABEL = {
    "invoice": "Рахунок-фактура", "waybill": "Видаткова накладна", "ttn": "Товарно-транспортна накладна",
    "label": "Маркування замовлення", "receipt": "Фіскальний чек",
}
TAX_PAYER = {
    "single2": "Платник єдиного податку 2 групи", "single3": "Платник єдиного податку 3 групи",
    "general": "Загальна система оподаткування",
}


def _day(at) -> date:
    return aware(at).astimezone(KYIV).date()


# the document sells goods: operations and equipment are not a part of the name (Володимир, 28.12.2026)
_OPERATION = re.compile(
    r"порізк|різання|нарізк|гільйотин|згинанн|фальцюв|бігування|друк|запечатуванн|монтаж|доставк|послуг|робот|виготовл", re.I
)
_SIZE = re.compile(r"^(Ø\s*\d|\d+\s*[×x]\s*\d|[АA]\d$)")


def _parts(params: str) -> list[str]:
    return [x for p in params.split("·") if (x := p.strip())]


def goods_name(name: str, params: str) -> str:
    """The same as admin-v2 features/print-forms/model.ts, and so is label_name."""
    name = re.sub(r"^друк\s+", "", name, flags=re.I)
    return ", ".join([name[:1].upper() + name[1:], *(p for p in _parts(params) if not _OPERATION.search(p))])


def label_name(name: str, params: str) -> str:
    """Short, for the checklist: the item and its size."""
    base = name.split(",")[0]
    size = None if re.search(r"\d", base) else next((p for p in _parts(params) if _SIZE.match(p)), None)
    return f"{base} {size}" if size else base


def has_docs(o: Orders) -> bool:
    """A private person who pays by card gets a receipt, an order of a super-order has the invoice there."""
    return o.payment_method == "bank" and o.super_order is None and o.reprint is None and o.total > 0 and stage(o.status) >= stage("pending")


def doc_date(o: Orders, kind: str) -> date:
    """The invoice has the day of the order, the waybill — the day it was ready; before that it is made today."""
    return _day(o.created_at if kind == "invoice" else (o.ready_at or o.done_at or utcnow()))


def state_of(o: Orders) -> str:
    """What the documents say; another one — the order has changed since."""
    lines = [[i.name, i.params, i.qty, str(cents(i.price)), str(cents(i.discount))] for i in o.items]
    what = [lines, str(cents(o.total)), str(o.payer_id), str(o.contact_id), str(o.company_id)]
    return hashlib.sha256(json.dumps(what, ensure_ascii=False).encode()).hexdigest()


async def issued(db: AsyncSession, o: Orders) -> list[IssuedForms]:
    q = select(IssuedForms).where(IssuedForms.order_id == o.id).order_by(IssuedForms.at, IssuedForms.id)
    return list((await db.execute(q)).scalars())


async def rows_of(db: AsyncSession, o: Orders) -> list[DocRow]:
    if not has_docs(o):
        return []
    made = await issued(db, o)
    out = []
    for kind in ("invoice", "waybill"):
        f = next((x for x in reversed(made) if x.kind == kind), None)
        known = f or kind == "invoice" or stage(o.status) >= stage("done")
        out.append(
            DocRow(
                kind=kind,
                number=f.number if f else o.number,
                date=(f.date if f else doc_date(o, kind)) if known else None,
                made={"at": aware(f.at), "author": f.author} if f else None,
                changed=bool(f and f.state != state_of(o)),
            )
        )
    return out


# ---------------------------------------------------------------- the pack of the print window

def branch_out(b: Branches) -> dict[str, str]:
    address = full_address(b)
    return {"name": b.name, "city": b.city, "address": f"м. {address}" if b.city else address, "phone": b.phone}


def missing_of(c: OwnCompanies) -> list[str]:
    code = "РНОКПП" if c.form == "fop" else "ЄДРПОУ"
    empty = (
        (not c.code, code), (c.vat and not c.vat_code, "ІПН"), (not c.address, "адреса"),
        (c.form == "tov" and not c.director, "директор"), (not c.accounts, "рахунок"),
    )
    return [name for wrong, name in empty if wrong]


def seller_out(c: OwnCompanies, phone: str, offer: set[str]) -> dict[str, Any]:
    fop = c.form == "fop"
    return {
        "id": c.id,
        "shortName": short_name(c),
        "fullName": f"Фізична особа-підприємець {c.name}" if fop else f"Товариство з обмеженою відповідальністю «{c.name}»",
        "codeLabel": "РНОКПП" if fop else "ЄДРПОУ",
        "code": c.code or "",
        "vatCode": c.vat_code,
        "vat": c.vat,
        "taxText": f"{TAX_PAYER[c.tax]}, {'платник ПДВ' if c.vat else 'не є платником ПДВ'}",
        "address": c.address,
        "phone": phone,
        "signerPost": "ФОП" if fop else "Директор",
        "signer": " ".join(reversed(c.name.split()[:2])) if fop else c.director,
        "offer": str(c.id) in offer,
        "accounts": list(dict.fromkeys(a["iban"] for a in by_preference(c.accounts))),
        # only those that are not hryvnia alone
        "currencies": {
            a["iban"]: [x.get("currency") or "UAH" for x in by_preference(c.accounts) if x["iban"] == a["iban"]]
            for a in c.accounts if (a.get("currency") or "UAH") != "UAH"
        },
        "missing": missing_of(c),
    }


async def _sellers(db: AsyncSession, phone: str) -> list[dict[str, Any]]:
    from src.services.offer import sellers_now

    offer = await sellers_now(db)
    return [seller_out(c, phone, offer) for c in await own_companies(db)]


async def buyer_out(db: AsyncSession, contact_id: Optional[uuid.UUID], payer_id: Optional[uuid.UUID], name: str = "") -> dict[str, Any]:
    contact = await db.get(Contacts, contact_id) if contact_id else None
    phone = phone_of(contact) if contact else None
    name = name or (contact.name if contact else "")
    out = {"name": name, "shortName": name, "code": None, "address": None, "phone": phone}
    if payer_id:
        c = await db.get(ClientCompanies, payer_id)
        out = {"name": c.full_name or c.name, "shortName": c.name, "code": c.code, "address": c.address or None, "phone": c.phone or phone}
    v = await terms.valid_of(db, payer_id or contact_id)  # type: ignore[arg-type]
    number = f"{v.contract.number} від {day_text(v.contract.date)}" if v else None
    return {**out, "contract": number, "contractSeller": str(v.contract.seller_id) if v else None}


NOBODY = {"name": "", "shortName": "", "code": None, "address": None, "phone": None, "contract": None, "contractSeller": None}


def _lines(o: Orders, prices: bool, total: Optional[Decimal] = None) -> list[dict[str, Any]]:
    """The lines add up to the total: the discount of the order is spread over them."""
    parts = split_sum(cents(o.total) if total is None else total, [cents(i.price) - cents(i.discount) for i in o.items])
    return [
        {
            "name": goods_name(i.name, i.params), "label": label_name(i.name, i.params), "quantity": i.qty,
            "unit": i.unit, "sum": float(part) if prices else None,
        }
        for i, part in zip(o.items, parts)
    ]


async def pack(db: AsyncSession, user: Users, refs: list[str]) -> dict[str, Any]:
    """Workers print only labels: no money and no client for them."""
    prices = await sees_prices(db, user)
    found = (await db.execute(select(Orders).where(Orders.number.in_(refs)))).scalars().all()
    by = {o.number: o for o in found}
    if not refs or any(r not in by for r in refs):
        raise missing("Замовлення не знайдено")
    branches = {b.id: b for b in await all_branches(db)}
    company_of = await _companies_of(db, found)
    docs = []
    for r in refs:
        o = by[r]
        state = state_of(o)
        buyer = await buyer_out(db, o.contact_id, o.payer_id, o.contact_name)
        forms = [{**form_out(f, o.number), "changed": f.state != state} for f in await issued(db, o)]
        d = o.delivery
        taxi = ", ".join(x for x in (d.get("city"), d.get("point")) if x) if d["type"] == "taxi" else ""
        docs.append({
            "ref": o.number, "merged": False, "superOrder": o.super_order, "branch": branch_out(branches[o.branch_id]),
            "companyId": company_of[o.id], "buyer": buyer if prices else NOBODY, "lines": _lines(o, prices),
            "total": float(o.total) if prices else None, "ttn": d.get("ttn"),
            **({} if o.super_order else {"dates": {k: doc_date(o, k) for k in ("invoice", "waybill")}}),
            "deliveryAddress": (taxi or buyer["address"] or "") if prices else "", "invoice": None,
            "issued": forms if prices else [],
            # filled in by routes/print_forms.py
            "receipts": [],
        })
    phone = next(iter(branches.values())).phone
    return {"sellers": await _sellers(db, phone) if prices else [], "docs": docs}


def form_out(f: IssuedForms, ref: str) -> dict[str, Any]:
    return {"kind": f.kind, "ref": ref, "number": f.number, "date": f.date, "companyId": f.company_id, "at": aware(f.at), "author": f.author}


async def _companies_of(db: AsyncSession, orders: Iterable[Orders]) -> dict[uuid.UUID, uuid.UUID]:
    """Orders of a super-order are sold by the company that has issued its invoice."""
    numbers = {o.super_order for o in orders if o.super_order}
    found = (await db.execute(select(SuperOrders).where(SuperOrders.number.in_(numbers)))).scalars() if numbers else ()
    by = {s.number: uuid.UUID(s.invoice["companyId"]) for s in found if s.invoice}
    return {o.id: by.get(o.super_order or "", o.company_id) for o in orders}


async def merged_pack(db: AsyncSession, s: SuperOrders) -> dict[str, Any]:
    """Goods of every order of the super-order that is not canceled; what was paid on its own is not in the invoice."""
    from src.services import contracts, merged

    m = (await merged.sums(db, [s.number]))[s.number]
    orders = [o for o in reversed(m.counted) if not s.invoice or m.to_pay(o) > 0]
    branches = await all_branches(db)
    branch = next((b for b in branches if orders and b.id == orders[0].branch_id), branches[0])
    contact = (await contracts.buyers_by(db, [s.buyer_id]))[s.buyer_id].contact
    buyer = await buyer_out(db, contact.id if contact else None, s.payer_id, "" if s.payer_id else s.payer_name)
    invoice = s.invoice and {"number": s.invoice_number, **{k: s.invoice[k] for k in ("date", "dueDate", "companyId")}}
    forms = select(IssuedForms).where(IssuedForms.super_order == s.number).order_by(IssuedForms.at, IssuedForms.id)
    doc = {
        "ref": s.number, "merged": True, "superOrder": None, "branch": branch_out(branch),
        "companyId": s.invoice["companyId"] if s.invoice else orders[0].company_id if orders else "", "buyer": buyer,
        "lines": [{**line, "order": o.number} for o in orders for line in _lines(o, True, m.to_pay(o))],
        "total": float(sum((m.to_pay(o) for o in orders), Decimal(0))), "ttn": None, "deliveryAddress": buyer["address"] or "",
        "invoice": invoice, "issued": [form_out(f, s.number) for f in (await db.execute(forms)).scalars()], "receipts": [],
    }
    return {"sellers": await _sellers(db, branches[0].phone), "docs": [doc]}


async def sellers_and_branch(db: AsyncSession, branch_id: uuid.UUID) -> dict[str, Any]:
    branches = await all_branches(db)
    branch = next((b for b in branches if b.id == branch_id), branches[0])
    return {"sellers": await _sellers(db, branches[0].phone), "branch": branch_out(branch)}


async def issue(db: AsyncSession, user: Users, forms: list[IssuedInput]) -> None:
    """Sent to the printer: the next print opens it with the same number and date."""
    if not await sees_prices(db, user) and any(f.kind != "label" for f in forms):
        raise forbidden("Немає доступу до цін")
    if any(not f.number for f in forms):
        raise bad("Вкажіть номер")
    companies = {c.id for c in await own_companies(db)}
    for f in forms:
        s = await db.get(SuperOrders, f.ref)
        o = None if s else await order_to_write(db, user, f.ref)
        if f.company_id not in companies:
            raise bad("Виберіть організацію")
        same = (IssuedForms.order_id == o.id if o else IssuedForms.super_order == f.ref, IssuedForms.kind == f.kind, IssuedForms.number == f.number)
        row: Optional[IssuedForms] = (await db.execute(select(IssuedForms).where(*same))).scalar_one_or_none()
        again = row is not None
        if not row:
            row = IssuedForms(order_id=o.id if o else None, super_order=None if o else f.ref, kind=f.kind, number=f.number, author=full_name(user))
            db.add(row)
        row.date, row.company_id, row.state = f.date, f.company_id, state_of(o) if o else ""
        what = "Повторно надруковано форму" if again else "Створено друковану форму"
        text = f"{what} «{LABEL[f.kind]}» № {f.number}"
        if o:
            await queue.drop(db, o, f.kind)
            log(db, o, user, "documents", text)
        else:
            db.add(SuperOrderEvents(super_order=f.ref, author=full_name(user), text=text))
        await db.flush()
    await db.commit()


# ---------------------------------------------------------------- act of reconciliation

HANDED = ("shipped", "successful")
PAID_BY = {
    "bank": "Оплата на рахунок", "cash": "Оплата готівкою", "card": "Оплата карткою", "liqpay": "Оплата карткою", "monopay": "Оплата карткою",
}


async def _entries(db: AsyncSession, buyer_id: uuid.UUID) -> list[dict[str, Any]]:
    """Everything between the print shop and the client: goods handed over are the debit, money is the credit."""
    orders = {o.id: o for o in (await db.execute(select(Orders).where(terms.of_buyers(Orders, [buyer_id])))).scalars()}
    companies = await _companies_of(db, orders.values())
    q = select(IssuedForms).where(IssuedForms.order_id.in_(list(orders)), IssuedForms.kind == "waybill").order_by(IssuedForms.at, IssuedForms.id)
    waybills = {f.order_id: f for f in (await db.execute(q)).scalars()}
    out = []
    for o in orders.values():
        if o.status in HANDED and o.total > 0:
            f = waybills.get(o.id)
            out.append({
                "date": f.date if f else _day(o.done_at or o.finish_at or o.created_at), "text": f"Видаткова накладна № {f.number if f else o.number}",
                "debit": cents(o.total), "credit": Decimal(0), "company": f.company_id if f else companies[o.id],
            })
    q = select(OrderPayments).where(OrderPayments.order_id.in_(list(orders)), OrderPayments.canceled.is_(None)).order_by(OrderPayments.at, OrderPayments.number)
    payments = list((await db.execute(q)).scalars())
    whole: dict[str, dict[str, Any]] = {}
    for p in payments:
        # parts of one transfer for a super-order are one line
        number = p.number.partition("/")[0]
        if number not in whole:
            whole[number] = {"date": _day(p.at), "text": f"{PAID_BY[p.method]}, {number}", "debit": Decimal(0), "credit": Decimal(0), "company": p.company_id}
            out.append(whole[number])
        whole[number]["credit"] += cents(p.amount)
    by = {p.id: p for p in payments}
    for r in (await db.execute(select(PaymentRefunds).where(PaymentRefunds.payment_id.in_(list(by))).order_by(PaymentRefunds.at))).scalars():
        out.append({
            "date": _day(r.at), "text": f"Повернення оплати, {r.number}", "debit": Decimal(0), "credit": -cents(r.amount), "company": by[r.payment_id].company_id,
        })
    # money paid in BAF counts from the day the order was made here
    for o in orders.values():
        if o.baf_paid:
            out.append({
                "date": _day(o.created_at), "text": f"Оплата за даними BAF, № {o.baf['number']}", "debit": Decimal(0),
                "credit": cents(o.baf_paid), "company": companies[o.id],
            })
    for rows in (await baf_refunds(db, list(orders))).values():
        for r in rows:
            out.append({"date": _day(r.at), "text": f"Повернення оплати, {r.number}", "debit": Decimal(0), "credit": -cents(r.amount), "company": r.company_id})
    return sorted(out, key=lambda e: e["date"])


async def reconciliation(db: AsyncSession, client_id: uuid.UUID, company_id: Optional[uuid.UUID], from_: date, to: date) -> dict[str, Any]:
    from src.services.contracts import buyers_by

    b = (await buyers_by(db, [client_id])).get(client_id)
    if not b:
        raise missing("Клієнта не знайдено")
    if from_ > to:
        raise bad("Перевірте період")
    entries, own = await _entries(db, client_id), await own_companies(db)
    if not own:
        raise bad("Спершу додайте свою компанію в розділі «Компанії»")
    if not company_id:
        # the company the client works with: the largest turnover
        turnover = lambda c: sum((e["debit"] + abs(e["credit"]) for e in entries if e["company"] == c.id), Decimal(0))  # noqa: E731
        company_id = max(own, key=lambda c: (turnover(c), c.is_default)).id
    mine = [e for e in entries if e["company"] == company_id]
    branches = await all_branches(db)
    contact = b.contact.id if b.contact else None
    return {
        **await sellers_and_branch(db, branches[0].id), "companyId": company_id, "from": from_, "to": to,
        "buyer": await buyer_out(db, contact, client_id if b.company else None),
        "opening": float(sum((e["debit"] - e["credit"] for e in mine if e["date"] < from_), Decimal(0))),
        "rows": [
            {"date": e["date"], "text": e["text"], "debit": float(e["debit"]), "credit": float(e["credit"])} for e in mine if from_ <= e["date"] <= to
        ],
    }
