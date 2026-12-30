"""«Друковані форми» of an order: what the sheets are filled with. No file is kept, only the number and the date."""
import hashlib
import json
import re
import uuid
from datetime import date
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.client import ClientCompanies, Contacts
from src.models.order import IssuedForms, Orders
from src.models.staff import Branches, OwnCompanies
from src.models.user import Users
from src.schemas.order import DocRow, IssuedInput
from src.services import queue
from src.services.access import aware, full_name, utcnow
from src.services.clients import phone_of
from src.services.order_base import cents, forbidden, log, order_to_write, own_companies, sees_prices, short_name, split_sum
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
    """A private person who pays by card gets a receipt, not an invoice."""
    return o.payment_method == "bank" and o.reprint is None and o.total > 0 and stage(o.status) >= stage("pending")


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


def _missing(c: OwnCompanies) -> list[str]:
    code = "РНОКПП" if c.form == "fop" else "ЄДРПОУ"
    empty = (
        (not c.code, code), (c.vat and not c.vat_code, "ІПН"), (not c.address, "адреса"),
        (c.form == "tov" and not c.director, "директор"), (not c.accounts, "рахунок"),
    )
    return [name for wrong, name in empty if wrong]


def seller_out(c: OwnCompanies, phone: str) -> dict[str, Any]:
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
        # the public offer comes with the step «contracts»
        "offer": False,
        "accounts": [a["iban"] for a in sorted(c.accounts, key=lambda a: not a["isMain"])],
        "missing": _missing(c),
    }


async def _buyer(db: AsyncSession, o: Orders) -> dict[str, Any]:
    contact = await db.get(Contacts, o.contact_id) if o.contact_id else None
    phone = phone_of(contact) if contact else None
    out = {"name": o.contact_name, "shortName": o.contact_name, "code": None, "address": None, "phone": phone}
    if o.payer_id:
        c = await db.get(ClientCompanies, o.payer_id)
        out = {"name": c.full_name or c.name, "shortName": c.name, "code": c.code, "address": c.address or None, "phone": c.phone or phone}
    return {**out, "contract": None, "contractSeller": None}


NOBODY = {"name": "", "shortName": "", "code": None, "address": None, "phone": None, "contract": None, "contractSeller": None}


def _lines(o: Orders, prices: bool) -> list[dict[str, Any]]:
    """The lines add up to the total: the discount of the order is spread over them."""
    parts = split_sum(cents(o.total), [cents(i.price) - cents(i.discount) for i in o.items])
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
    docs = []
    for r in refs:
        o = by[r]
        state = state_of(o)
        buyer = await _buyer(db, o)
        forms = [
            {
                "kind": f.kind, "ref": o.number, "number": f.number, "date": f.date, "companyId": f.company_id,
                "at": aware(f.at), "author": f.author, "changed": f.state != state,
            }
            for f in await issued(db, o)
        ]
        d = o.delivery
        taxi = ", ".join(x for x in (d.get("city"), d.get("point")) if x) if d["type"] == "taxi" else ""
        docs.append({
            "ref": o.number, "merged": False, "superOrder": None, "branch": branch_out(branches[o.branch_id]),
            "companyId": o.company_id, "buyer": buyer if prices else NOBODY, "lines": _lines(o, prices),
            "total": float(o.total) if prices else None, "ttn": d.get("ttn"),
            "dates": {k: doc_date(o, k) for k in ("invoice", "waybill")},
            "deliveryAddress": (taxi or buyer["address"] or "") if prices else "", "invoice": None,
            "issued": forms if prices else [], 
            # filled in by routes/print_forms.py
            "receipts": [],
        })
    phone = next(iter(branches.values())).phone
    return {"sellers": [seller_out(c, phone) for c in await own_companies(db)] if prices else [], "docs": docs}


async def sellers_and_branch(db: AsyncSession, branch_id: uuid.UUID) -> dict[str, Any]:
    branches = await all_branches(db)
    branch = next((b for b in branches if b.id == branch_id), branches[0])
    return {"sellers": [seller_out(c, branches[0].phone) for c in await own_companies(db)], "branch": branch_out(branch)}


async def issue(db: AsyncSession, user: Users, forms: list[IssuedInput]) -> None:
    """Sent to the printer: the next print opens it with the same number and date."""
    if not await sees_prices(db, user) and any(f.kind != "label" for f in forms):
        raise forbidden("Немає доступу до цін")
    if any(not f.number for f in forms):
        raise bad("Вкажіть номер")
    companies = {c.id for c in await own_companies(db)}
    for f in forms:
        o = await order_to_write(db, user, f.ref)
        if f.company_id not in companies:
            raise bad("Виберіть організацію")
        same = (IssuedForms.order_id == o.id, IssuedForms.kind == f.kind, IssuedForms.number == f.number)
        row: Optional[IssuedForms] = (await db.execute(select(IssuedForms).where(*same))).scalar_one_or_none()
        again = row is not None
        if not row:
            row = IssuedForms(order_id=o.id, kind=f.kind, number=f.number, author=full_name(user))
            db.add(row)
        row.date, row.company_id, row.state = f.date, f.company_id, state_of(o)
        what = "Повторно надруковано форму" if again else "Створено друковану форму"
        await queue.drop(db, o, f.kind)
        log(db, o, user, "documents", f"{what} «{LABEL[f.kind]}» № {f.number}")
        await db.flush()
    await db.commit()
