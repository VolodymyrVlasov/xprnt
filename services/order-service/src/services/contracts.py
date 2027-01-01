"""«Договори»: from a draft to its end. The rules and the wording are of admin-v2 mocks/contractStore.ts.

What a contract lets an order do is in terms.py, the texts are in contract_text.py, the public offer is in offer.py.
"""
import re
import tempfile
import uuid
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any, Iterable, Optional, Sequence

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from src.models.client import ClientCompanies, CompanyMembers, Contacts
from src.models.contract import ContractAddenda, ContractEvents, Contracts, ContractTemplates
from src.models.staff import Branches, OwnCompanies
from src.models.user import Users
from src.schemas.contract import AddendumInput, ContractDraft, ContractPatch, ContractSettings, EndInput, SendContract, SignContract
from src.services.own_companies import by_preference
from src.services import channels, clients, contract_text as t, mail, terms
from src.services.access import aware, email_valid, full_name, utcnow
from src.services.contract_text import TEXTS, build_sheet, pay_text, state_on, terms_error, terms_on, text_problems
from src.services.files import stored_file
from src.services.order_base import cents, day_text, own_companies, short_name
from src.services.order_docs import missing_of
from src.services.order_states import LABEL as ORDER_LABEL
from src.services.panel import _save, _saved
from src.services.pdf import file_name, sheet_pdf
from src.services.staff import all_branches, bad, conflict, full_address, missing, today
from src.services.telegram import NotSent, Unknown

NOT_FOUND = "Договір не знайдено"
CHANNEL = {"edo": "Вчасно.ЕДО", "email": "e-mail", "paper": "на папері"}


# ---------------------------------------------------------------- settings

async def settings_of(db: AsyncSession) -> dict[str, Any]:
    """Until the admin saves them: the offer is on behalf of every ФОП."""
    if saved := await _saved(db, "contracts"):
        return saved
    return {
        "offerSellers": [str(c.id) for c in await own_companies(db) if c.form == "fop"], "site": "", "email": "", "consent": True,
        "defaults": {"pay": t.DEFAULT_PAY, "limit": 30_000, "prolong": True}, "remindDays": 60,
    }


async def save_settings(db: AsyncSession, b: ContractSettings) -> dict[str, Any]:
    own = {c.id for c in await own_companies(db)}
    if not b.offer_sellers or not set(b.offer_sellers) <= own:
        raise bad("Виберіть продавців оферти")
    if b.email and not email_valid(b.email):
        raise bad("Перевірте e-mail")
    if not 1 <= b.remind_days <= 365:
        raise bad("Нагадати за: від 1 до 365 днів")
    s = b.model_dump(mode="json", by_alias=True)
    if wrong := terms_error({**s["defaults"], "until": "9999-12-31"}, ""):
        raise bad(wrong)
    s["site"] = re.sub(r"/$", "", re.sub(r"^https?://", "", s["site"]))
    await _save(db, "contracts", s)
    return s


# ---------------------------------------------------------------- parties

@dataclass
class Buyer:
    kind: str
    row: Any
    # of a company: the main contact first
    people: list[Contacts]

    @property
    def company(self) -> Optional[ClientCompanies]:
        return self.row if self.kind == "companies" else None

    @property
    def contact(self) -> Optional[Contacts]:
        return self.people[0] if self.people else None

    @property
    def email(self) -> Optional[str]:
        points = self.contact.points if self.contact else []
        return (self.company and self.company.email) or next((p.value for p in points if p.kind == "email"), None)


async def buyers_by(db: AsyncSession, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, Buyer]:
    ids = list(set(ids))
    if not ids:
        return {}
    companies = (await db.execute(select(ClientCompanies).where(ClientCompanies.id.in_(ids)))).scalars().all()
    people: dict[uuid.UUID, list[Contacts]] = {}
    q = (
        select(CompanyMembers.company_id, Contacts).join(Contacts, Contacts.id == CompanyMembers.contact_id)
        .where(CompanyMembers.company_id.in_(ids), CompanyMembers.until.is_(None), Contacts.merged_into_id.is_(None))
        .order_by(CompanyMembers.is_main_contact.desc(), CompanyMembers.created_at)
    )
    for company_id, c in (await db.execute(q)).all():
        people.setdefault(company_id, []).append(c)
    contacts = (await db.execute(select(Contacts).where(Contacts.id.in_(ids)))).scalars().all()
    return {c.id: Buyer("companies", c, people.get(c.id, [])) for c in companies} | {c.id: Buyer("contacts", c, [c]) for c in contacts}


async def buyer_to_write(db: AsyncSession, buyer_id: uuid.UUID | str, unknown: str = "Виберіть покупця") -> Buyer:
    """Locked till the commit, so a buyer never gets two contracts or two open super-orders at once."""
    for model in (ClientCompanies, Contacts):
        q = select(model).where(model.id == buyer_id, model.merged_into_id.is_(None)).with_for_update(key_share=True)
        if buyer_id and (await db.execute(q)).scalar_one_or_none():
            buyer = (await buyers_by(db, [buyer_id]))[buyer_id]  # type: ignore[list-item,index]
            # an employee or a supplier who buys is a client too
            buyer.row.is_client = True
            return buyer
    raise bad(unknown)


def seller_for(b: Buyer, own: Sequence[OwnCompanies]) -> OwnCompanies:
    """A payer of VAT buys from a payer of VAT, the others from the default company."""
    vat = b.company is not None and b.company.vat is True
    return next((c for c in own if vat and c.vat), None) or next((c for c in own if c.is_default), own[0])


# ---------------------------------------------------------------- what goes into a text

@dataclass
class Office:
    """Everything a text needs besides the contract itself."""

    own: dict[uuid.UUID, OwnCompanies]
    branch: Branches
    settings: dict[str, Any]
    templates: dict[str, ContractTemplates]

    @property
    def values(self) -> dict[str, str]:
        """What is the same in every text; an empty value leaves a yellow place."""
        s = self.settings
        return {
            "branch_address": f"м. {full_address(self.branch)}" if self.branch.city and self.branch.address else "[адреса видачі]", "phone": phone_text(self.branch.phone),
            "site": s["site"] or "[адреса сайту]", "email": s["email"] or "[e-mail]",
        }


async def office_of(db: AsyncSession) -> Office:
    branches = await all_branches(db)
    found = (await db.execute(select(ContractTemplates).order_by(ContractTemplates.updated_at))).scalars()
    return Office(
        own={c.id: c for c in await own_companies(db)}, branch=next((b for b in branches if b.workshop), branches[0]),
        settings=await settings_of(db), templates={x.id: x for x in found},
    )


def phone_text(p: str) -> str:
    n = re.sub(r"^38(?=0\d{9}$)", "", re.sub(r"\D", "", p))
    return re.sub(r"^(0800)(\d{3})(\d{3})$", r"\1 \2 \3", n)


def details(c: OwnCompanies) -> str:
    iban = next((a["iban"] for a in by_preference(c.accounts)), None)
    code = "РНОКПП" if c.form == "fop" else "ЄДРПОУ"
    parts = (
        short_name(c), f"{code} {c.code or '[код]'}", f"ІПН {c.vat_code or '[ІПН]'}" if c.vat else "", c.address or "[адреса]",
        f"IBAN {iban or '[рахунок]'}",
    )
    return ", ".join(x for x in parts if x)


def _buyer_details(b: Buyer) -> str:
    c = b.company
    phone = (c and c.phone) or (clients.phone_of(b.contact) if b.contact else None)
    if not c:
        return ", ".join(x for x in (b.row.name, phone) if x)
    code = "РНОКПП" if len(c.code or "") == 10 else "ЄДРПОУ"
    parts = (c.name, f"{code} {c.code or '[код]'}", c.address or "[адреса]", f"IBAN {c.iban}" if c.iban else "", phone)
    return ", ".join(x for x in parts if x)


def _sheet(o: Office, c: Contracts, b: Buyer, a: Optional[ContractAddenda] = None, sections: Optional[list] = None) -> dict[str, Any]:
    own = o.own[c.seller_id]
    template = _addendum(o) if a else o.templates[c.template_id]
    name = f"Фізична особа-підприємець {own.name}" if own.form == "fop" else (
        f"ТОВ «{own.name}», від імені якого діє директор {own.director or '[директор]'}"
    )
    doc = a or c
    values = {
        **o.values,
        "contract_no": c.number,
        "contract_date": day_text(c.date),
        "seller": name,
        "buyer": f"{b.row.name}, від імені якого діє {c.signer or '[підписує покупець]'}" if b.company else b.row.name,
        "vat_text": "з урахуванням ПДВ" if own.vat else "без ПДВ",
        "seller_details": f"Продавець: {details(own)}.",
        "buyer_details": f"Покупець: {_buyer_details(b)}.",
        **t.term_values(doc.terms, c.prolong),
        **({"addendum_no": str(a.number), "from_date": day_text(a.from_)} if a else {}),
    }
    return build_sheet(
        template.title, sections if sections is not None else template.sections if a else sections_of(o, c), values,
        TEXTS[template.kind]["preamble"], doc.terms["pay"], f"м. {o.branch.city or '[місто]'}", day_text(doc.date),
        [own.director if own.form == "tov" else own.name, c.signer or b.row.name],
    )


def _addendum(o: Office) -> ContractTemplates:
    return next(x for x in o.templates.values() if x.kind == "addendum")


def sections_of(o: Office, c: Contracts) -> list[dict]:
    return c.sections if c.sections is not None else o.templates[c.template_id].sections


def office_problem(o: Office, sections: list[dict]) -> list[dict[str, str]]:
    uses = lambda v: any(f"{{{v}}}" in c for s in sections for c in s["clauses"])  # noqa: E731
    s = o.settings
    # the city stands at the top of every contract
    where = (("адреса сайту", not s["site"] and uses("site")), ("e-mail для звернень", not s["email"] and uses("email")), ("місто й адреса філії", not o.branch.city or not o.branch.address))
    names = [n for n, no in where if no]
    return [{"kind": "office", "text": f"Не вказано: {', '.join(names)}"}] if names else []


def _problems(o: Office, c: Contracts, b: Buyer, a: Optional[ContractAddenda] = None) -> list[dict[str, str]]:
    """Why the document cannot be sent."""
    own, out = o.own[c.seller_id], []
    if lost := missing_of(own):
        out.append({"kind": "seller", "text": f"Бракує реквізитів {short_name(own)}: {', '.join(lost)}"})
    if b.company:
        empty = ((not b.company.code, "ЄДРПОУ / ІПН"), (not b.company.address, "адреса"), (not c.signer, "хто підписує"))
        if names := [n for no, n in empty if no]:
            out.append({"kind": "buyer", "text": f"Бракує реквізитів {b.row.name}: {', '.join(names)}"})
    sections = _addendum(o).sections if a else sections_of(o, c)
    return [*out, *office_problem(o, sections), *text_problems(sections, "", "addendum" if a else "contract")]


# ---------------------------------------------------------------- views

def _file(f: Any) -> dict[str, Any]:
    return {"id": str(f.id), "name": f.name, "size": f.size}


def _state(c: Contracts, o: dict[str, Any]) -> str:
    return state_on(c.values(), today().isoformat(), o["remindDays"])


async def rows(db: AsyncSession, found: Sequence[Contracts]) -> list[dict[str, Any]]:
    settings, day = await settings_of(db), today().isoformat()
    buyers = await buyers_by(db, [c.buyer_id for c in found])
    debt = await terms.debts(db, buyers)
    own = {c.id: c for c in await own_companies(db)}
    out = []
    for c in found:
        now, state, owes, b = terms_on(c.values(), day), _state(c, settings), debt.get(c.buyer_id, terms.ZERO), buyers[c.buyer_id]
        out.append({
            "id": str(c.id), "number": c.number, "date": c.date.isoformat(), "buyerId": str(c.buyer_id), "buyerName": b.row.name,
            "contactName": b.contact.name if b.company and b.contact else None, "sellerId": str(c.seller_id),
            "sellerName": short_name(own[c.seller_id]), "terms": now, "prolong": c.prolong, "debt": float(owes),
            # the limit counts from the signature
            "over": state in terms.VALID and now["pay"]["kind"] != "prepay" and owes > cents(now["limit"]),
            "state": state, "managerName": c.manager_name,
        })
    return out


async def journal(db: AsyncSession, q: dict[str, Any]) -> list[dict[str, Any]]:
    """Filtered here, not in the base: the state and the debt follow from the day and from the money."""
    where = []
    if q.get("seller_id"):
        where.append(Contracts.seller_id == q["seller_id"])
    if q.get("buyer_id"):
        where.append(terms.of_buyers(Contracts, [q["buyer_id"]]))
    if q.get("manager"):
        where.append(Contracts.manager_name == q["manager"])
    found = await db.execute(select(Contracts).where(*where))
    need, states, pay = q["q"].strip().lower(), q["states"], q["pay"]
    out = [
        r for r in await rows(db, found.scalars().all())
        if (not need or any(need in (x or "").lower() for x in (r["number"], r["buyerName"], r["contactName"])))
        and (states is None or r["state"] in states) and (pay is None or r["terms"]["pay"]["kind"] in pay)
        and (not q.get("until") or r["terms"]["until"] <= q["until"].isoformat()) and (not q.get("over") or r["over"])
    ]
    return sorted(out, key=lambda r: (r["date"], r["number"]), reverse=True)


async def settlements(db: AsyncSession, buyer_id: uuid.UUID) -> list[dict[str, Any]]:
    """What the buyer owes: super-orders and orders on their own."""
    from src.services import merged

    due = await terms.dues(db, [buyer_id])
    numbers = {o.super_order for o, _ in due if o.super_order}
    out = [
        {"number": r["number"], "merged": True, "due": r["due"], "text": (
            f"{merged.STATE_LABEL[r['state']].lower()} · {r['ordersCount']} "
            f"{t.plural(r['ordersCount'], 'замовлення', 'замовлення', 'замовлень')}"
        )}
        for r in (await merged.rows(db, await merged.by_numbers(db, numbers)) if numbers else [])
    ]
    return out + [
        {"number": o.number, "merged": False, "text": ORDER_LABEL[o.status].lower(), "due": float(left)} for o, left in due if not o.super_order
    ]


def _signable(x: Contracts | ContractAddenda) -> dict[str, Any]:
    return {"sent": x.sent, "signedAt": x.signed_at and x.signed_at.isoformat(), "scan": x.scan}


async def view(db: AsyncSession, c: Contracts) -> dict[str, Any]:
    b, o = (await buyers_by(db, [c.buyer_id]))[c.buyer_id], await office_of(db)
    return {
        **(await rows(db, [c]))[0],
        **_signable(c),
        "buyerKind": b.kind, "buyerEmail": b.email, "signers": [p.name for p in b.people], "signer": c.signer,
        "templateId": c.template_id, "ownTerms": c.terms, "ownText": c.sections is not None, "sheet": c.frozen or _sheet(o, c, b),
        "problems": _problems(o, c, b) if c.state == "draft" else [], "end": c.end, "files": c.files,
        "addenda": [
            {
                **_signable(a), "id": str(a.id), "number": a.number, "date": a.date.isoformat(), "from": a.from_.isoformat(),
                "terms": a.terms, "state": a.state, "frozen": a.frozen, "sheet": a.frozen or _sheet(o, c, b, a),
                "problems": _problems(o, c, b, a) if a.state == "draft" else [],
            }
            for a in c.addenda
        ],
        "settlements": await settlements(db, c.buyer_id),
    }


async def text_view(db: AsyncSession, c: Contracts, sections: Optional[list[dict]] = None) -> dict[str, Any]:
    o = await office_of(db)
    sections = sections_of(o, c) if sections is None else sections
    b = (await buyers_by(db, [c.buyer_id]))[c.buyer_id]
    return {
        "title": f"Договір № {c.number}", "sections": sections, "sheet": _sheet(o, c, b, None, sections),
        "problems": [*office_problem(o, sections), *text_problems(sections, "", "contract")], "before": None,
    }


async def history(db: AsyncSession, c: Contracts) -> list[dict[str, Any]]:
    q = select(ContractEvents).where(ContractEvents.contract_id == c.id).order_by(ContractEvents.at.desc(), ContractEvents.id.desc())
    return [
        {"id": str(e.id), "at": aware(e.at), "author": e.author, "text": e.text, **({"sub": e.sub} if e.sub else {})}
        for e in (await db.execute(q)).scalars()
    ]


async def buyers(db: AsyncSession, q: str, buyer_id: Optional[uuid.UUID] = None) -> list[dict[str, Any]]:
    ids: list[uuid.UUID] = [buyer_id] if buyer_id else []
    if not buyer_id:
        for kind, model in (("companies", ClientCompanies), ("contacts", Contacts)):
            where = [model.merged_into_id.is_(None), *([clients.matches(kind, q)] if q.strip() else [])]
            ids += (await db.execute(select(model.id).where(*where).order_by(model.name).limit(20 - len(ids)))).scalars()
    by, own = await buyers_by(db, ids), await own_companies(db)
    live = await live_of(db, ids)
    out = []
    for b in (by[i] for i in ids if i in by):
        sub = " · ".join(x for x in (b.company.code, b.contact and b.contact.name) if x) if b.company else "контакт"
        c = live.get(b.row.id)
        out.append({
            "id": str(b.row.id), "kind": b.kind, "name": b.row.name, "sub": sub, "sellerId": str(seller_for(b, own).id) if own else "",
            "contract": {"id": str(c.id), "number": c.number} if c else None,
        })
    return out


# ---------------------------------------------------------------- a contract from a draft to its end

async def find(db: AsyncSession, contract_id: uuid.UUID, lock: bool = False) -> Contracts:
    q = select(Contracts).where(Contracts.id == contract_id)
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    c = (await db.execute(q)).scalar_one_or_none()
    if not c:
        raise missing(NOT_FOUND)
    return c


async def live_of(db: AsyncSession, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, Contracts]:
    """A draft, a sent or a signed contract: a buyer has one at most."""
    found = (await db.execute(select(Contracts).where(terms.of_buyers(Contracts, ids)))).scalars()
    day = today().isoformat()
    return {c.buyer_id: c for c in found if state_on(c.values(), day, 0) != "ended"}


def event(db: AsyncSession, c: Contracts, author: str, text_: str, sub: Optional[str] = None) -> None:
    db.add(ContractEvents(contract_id=c.id, author=author, text=text_, sub=sub or ""))


async def _no_other(db: AsyncSession, buyer_id: uuid.UUID) -> None:
    if live := (await live_of(db, [buyer_id])).get(buyer_id):
        raise conflict(f"У покупця вже є договір № {live.number}")


async def _lock_numbers(db: AsyncSession) -> None:
    if db.get_bind().dialect.name == "postgresql":
        await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('contracts'))"))


async def _seller(db: AsyncSession, seller_id: Any) -> uuid.UUID:
    if not seller_id or not await db.get(OwnCompanies, seller_id):
        raise bad("Виберіть продавця")
    return seller_id


async def _template(db: AsyncSession, template_id: str) -> ContractTemplates:
    found = await db.get(ContractTemplates, template_id)
    if not found or found.kind != "contract":
        raise bad("Виберіть шаблон")
    return found


async def create(db: AsyncSession, user: Users, b: ContractDraft) -> Contracts:
    buyer = await buyer_to_write(db, b.buyer_id)
    await _no_other(db, buyer.row.id)
    seller, template, day, values = await _seller(db, b.seller_id), await _template(db, b.template_id), today(), b.terms.values()
    if wrong := terms_error(values, day.isoformat()):
        raise bad(wrong)
    await _lock_numbers(db)
    used = (await db.execute(select(Contracts.number).where(Contracts.number.like(f"%/{day.year}")))).scalars()
    company = buyer.company is not None
    c = Contracts(
        id=uuid.uuid4(), number=t.next_number(used, day.year), date=day, payer_id=buyer.row.id if company else None,
        contact_id=None if company else buyer.row.id, buyer_name=buyer.row.name, signer=buyer.contact.name if buyer.contact else "",
        seller_id=seller, template_id=template.id, terms=values, prolong=b.prolong, state="draft", files=[], addenda=[],
        manager_name=full_name(user),
    )
    db.add(c)
    await db.flush()
    event(db, c, full_name(user), "Договір створено", pay_text(values["pay"]))
    await db.commit()
    return c


def _draft_only(c: Contracts) -> None:
    if c.state != "draft":
        raise conflict("Договір уже надіслано: поверніть його в чернетку")


async def patch(db: AsyncSession, user: Users, contract_id: uuid.UUID, b: ContractPatch) -> Contracts:
    c = await find(db, contract_id, lock=True)
    _draft_only(c)
    sent = b.model_fields_set
    if b.number is not None:
        number = re.sub(r"^№\s*", "", b.number.strip()).strip()
        if not t.parse_number(number):
            raise bad("Номер договору: 22/2026")
        await _lock_numbers(db)
        if (await db.execute(select(Contracts.id).where(Contracts.number == number, Contracts.id != c.id))).first():
            raise conflict(f"Договір № {number} вже є")
        c.number = number
    if "date" in sent:
        if not b.date:
            raise bad("Вкажіть дату договору")
        c.date = b.date
    if b.seller_id:
        c.seller_id = await _seller(db, b.seller_id)
    if b.template_id:
        c.template_id = (await _template(db, b.template_id)).id
    if b.prolong is not None:
        c.prolong = b.prolong
    if b.terms:
        c.terms = b.terms.values()
    if wrong := terms_error(c.terms, c.date.isoformat()):
        raise bad(wrong)
    was = c.signer
    if b.signer is not None:
        c.signer = b.signer
    if b.buyer_id and b.buyer_id != c.buyer_id:
        buyer = await buyer_to_write(db, b.buyer_id)
        with db.no_autoflush:
            await _no_other(db, buyer.row.id)
        company = buyer.company is not None
        c.payer_id, c.contact_id = (buyer.row.id, None) if company else (None, buyer.row.id)
        c.buyer_name = buyer.row.name
        if b.signer is None or b.signer == was:
            c.signer = buyer.contact.name if buyer.contact else ""
    text_changed = False
    if "sections" in sent:
        sections = None if b.sections is None else [s.model_dump() for s in b.sections]
        if sections is not None:
            check_text(sections)
            if sections == (await db.get(ContractTemplates, c.template_id)).sections:
                sections = None
        text_changed = sections != c.sections
        c.sections = sections
    event(db, c, full_name(user), "Змінено текст договору" if text_changed else "Змінено договір")
    await db.commit()
    return c


async def remove(db: AsyncSession, contract_id: uuid.UUID) -> None:
    c = await find(db, contract_id, lock=True)
    _draft_only(c)
    await db.delete(c)
    await db.commit()


def _part(c: Contracts, addendum_id: Optional[uuid.UUID]) -> tuple[Contracts | ContractAddenda, Optional[ContractAddenda], str]:
    """The contract itself or one of its addenda: both are signed in one way."""
    if not addendum_id:
        return c, None, "Договір"
    a = next((x for x in c.addenda if x.id == addendum_id), None)
    if not a:
        raise missing("Додаткову угоду не знайдено")
    return a, a, f"Додаткова угода № {a.number}"


async def send(db: AsyncSession, user: Users, contract_id: uuid.UUID, b: SendContract) -> Contracts:
    c = await find(db, contract_id, lock=True)
    doc, a, name = _part(c, b.addendum_id)
    if doc.state != "draft":
        raise conflict(f"{name}: уже надіслано")
    if b.channel == "edo":
        raise conflict("Надсилання через Вчасно.ЕДО ще не працює: надішліть e-mail або на папері")
    email = b.email or None
    if b.channel == "email" and not email_valid(email or ""):
        raise bad("Вкажіть e-mail покупця")
    buyer, o = (await buyers_by(db, [c.buyer_id]))[c.buyer_id], await office_of(db)
    if problems := _problems(o, c, buyer, a):
        raise conflict(problems[0]["text"])
    box = await channels.box_of(db) if b.channel == "email" else None
    if b.channel == "email" and not box:
        raise conflict("Пошту не підключено: підключіть її в налаштуваннях «Чатів»")
    doc.frozen = _sheet(o, c, buyer, a)
    doc.state = "sent"
    mark = {"channel": b.channel, "email": email if box else None, "at": utcnow().isoformat()}
    doc.sent = mark
    sub = " · ".join(x for x in (CHANNEL[b.channel], mark["email"]) if x)
    if not box:
        event(db, c, full_name(user), f"{name}: надіслано на підпис", sub)
        await db.commit()
        return c
    # marked first: a second click sends no second letter, and nothing is locked while the mail server thinks
    sheet, sender, number = doc.frozen, await channels.sender_of(db), c.number
    await db.commit()
    title = f"{name} № {number}" if not a else f"{name} до договору № {number}"
    problem = None
    try:
        await run_in_threadpool(_letter, box, sender, email, title, sheet)
    except NotSent as e:
        problem = str(e) or "Пошта не прийняла листа"
    except Unknown:
        sub += " · поштовий сервер не підтвердив надсилання"
    c = await find(db, contract_id, lock=True)
    doc = _part(c, b.addendum_id)[0]
    if problem:
        if doc.sent == mark and doc.state == "sent":
            doc.state, doc.sent, doc.frozen = "draft", None, None
        event(db, c, full_name(user), f"{name}: не надіслано", f"{sub} · {problem}")
        await db.commit()
        raise conflict(problem)
    event(db, c, full_name(user), f"{name}: надіслано на підпис", sub)
    await db.commit()
    return c


def _letter(box: mail.Box, sender: str, to: str, title: str, sheet: dict[str, Any]) -> None:
    send_pdf(box, sender, to, title, f"Добрий день!\n\nНадсилаємо документ на підпис: {title}. Файл у вкладенні.", sheet_pdf(sheet))


def send_pdf(box: mail.Box, sender: str, to: str, title: str, text_: str, data: bytes) -> None:
    """Blocks: call it with run_in_threadpool."""
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "file.pdf"
        path.write_bytes(data)
        mail.send(box, sender, to, title, text_, [], (file_name(title), "application/pdf", path), False)


async def recall(db: AsyncSession, user: Users, contract_id: uuid.UUID, addendum_id: Optional[uuid.UUID]) -> Contracts:
    c = await find(db, contract_id, lock=True)
    doc, _, name = _part(c, addendum_id)
    if doc.state != "sent":
        raise conflict(f"{name}: уже підписано" if doc.state == "signed" else f"{name}: ще не надіслано")
    doc.state, doc.sent, doc.frozen = "draft", None, None
    event(db, c, full_name(user), f"{name}: повернуто в чернетку")
    await db.commit()
    return c


async def sign(db: AsyncSession, user: Users, contract_id: uuid.UUID, b: SignContract) -> Contracts:
    c = await find(db, contract_id, lock=True)
    doc, a, name = _part(c, b.addendum_id)
    if doc.state != "sent":
        raise conflict(f"{name}: спершу надішліть на підпис")
    if not b.date or b.date < doc.date:
        raise bad("Дата підписання раніша за дату документа")
    if b.date > today():
        raise bad("Дата підписання ще не настала")
    doc.state, doc.signed_at = "signed", b.date
    doc.scan = _file(await stored_file(db, b.file.id)) if b.file else None
    # the terms cannot be older than the signature under them
    if a and a.from_ < b.date:
        a.from_ = b.date
    event(db, c, full_name(user), f"{name}: підписано {day_text(b.date)}", doc.scan and doc.scan["name"])
    await db.commit()
    return c


def _signed_now(c: Contracts) -> None:
    if state_on(c.values(), today().isoformat(), 0) not in terms.VALID:
        raise conflict("Договір не діє")


async def add_addendum(db: AsyncSession, user: Users, contract_id: uuid.UUID, b: AddendumInput) -> Contracts:
    c = await find(db, contract_id, lock=True)
    _signed_now(c)
    if open_ := next((a for a in c.addenda if a.state != "signed"), None):
        raise conflict(f"Додаткова угода № {open_.number} ще не підписана")
    if not b.from_ or b.from_ < today():
        raise bad("Умови діють від сьогодні або пізніше")
    values = b.terms.values()
    if wrong := terms_error(values, b.from_.isoformat()):
        raise bad(wrong)
    if values == terms_on(c.values(), b.from_.isoformat()):
        raise bad("Умови не змінилися")
    a = ContractAddenda(
        id=uuid.uuid4(), number=max((x.number for x in c.addenda), default=0) + 1, date=today(), from_=b.from_, terms=values, state="draft"
    )
    c.addenda.append(a)
    event(db, c, full_name(user), f"Створено додаткову угоду № {a.number}", f"{pay_text(values['pay'])} · з {day_text(a.from_)}")
    await db.commit()
    return c


async def remove_addendum(db: AsyncSession, user: Users, contract_id: uuid.UUID, addendum_id: uuid.UUID) -> Contracts:
    c = await find(db, contract_id, lock=True)
    a = _part(c, addendum_id)[1]
    if a.state != "draft":
        raise conflict(f"Додаткова угода № {a.number}: видалити можна лише чернетку")
    c.addenda.remove(a)
    event(db, c, full_name(user), f"Видалено чернетку додаткової угоди № {a.number}")
    await db.commit()
    return c


async def end(db: AsyncSession, user: Users, contract_id: uuid.UUID, b: EndInput) -> Contracts:
    """The debt stays; new orders go by the offer from this day."""
    c = await find(db, contract_id, lock=True)
    _signed_now(c)
    if not b.date or b.date < (c.signed_at or c.date):
        raise bad("Дата завершення раніша за підписання")
    c.end = {"date": b.date.isoformat(), "reason": b.reason}
    event(db, c, full_name(user), f"Договір завершується {day_text(b.date)}", t.END_REASON[b.reason])
    await db.commit()
    return c


async def add_file(db: AsyncSession, user: Users, contract_id: uuid.UUID, file_id: uuid.UUID) -> Contracts:
    c = await find(db, contract_id, lock=True)
    f = await stored_file(db, file_id)
    c.files = [*c.files, _file(f)]
    event(db, c, full_name(user), f"Додано файл {f.name}")
    await db.commit()
    return c


# ---------------------------------------------------------------- templates

def check_text(sections: list[dict], title: str = "") -> None:
    if words := t.service_words(sections, title):
        raise bad(t.words_error(words))


def check_whole(sections: list[dict], title: str) -> None:
    if not sections:
        raise bad("Текст порожній")
    empty = next((n for n, s in enumerate(sections, 1) if not s["title"].strip() or not s["clauses"]), None)
    if empty:
        raise bad(f"Розділ {empty}: вкажіть назву й текст")
    check_text(sections, title)


async def template_rows(db: AsyncSession) -> list[dict[str, Any]]:
    used = dict((await db.execute(select(Contracts.template_id, func.count()).group_by(Contracts.template_id))).tuples().all())
    addenda = (await db.execute(select(func.count()).select_from(ContractAddenda))).scalar_one()
    found = (await db.execute(select(ContractTemplates))).scalars()
    order = sorted(found, key=lambda x: (x.id not in ("sale", "addendum"), x.id == "addendum", x.name))
    return [
        {"id": x.id, "kind": x.kind, "name": x.name, "updatedAt": aware(x.updated_at), "used": used.get(x.id, 0) if x.kind == "contract" else addenda}
        for x in order
    ]


async def template(db: AsyncSession, template_id: str) -> ContractTemplates:
    x = await db.get(ContractTemplates, template_id)
    if not x:
        raise missing("Шаблон не знайдено")
    return x


async def template_text(db: AsyncSession, x: ContractTemplates, sections: Optional[list[dict]] = None) -> dict[str, Any]:
    """A sample shows how the template looks: the values of a contract stay as names."""
    sections = x.sections if sections is None else sections
    sheet = build_sheet(x.title, sections, (await office_of(db)).values, TEXTS[x.kind]["preamble"])
    return {"title": x.name, "sections": sections, "sheet": sheet, "problems": text_problems(sections, x.title, x.kind), "before": None}


async def save_template(db: AsyncSession, x: ContractTemplates, sections: list[dict]) -> ContractTemplates:
    check_whole(sections, x.title)
    x.sections, x.updated_at = sections, utcnow()
    await db.commit()
    return x


async def copy_template(db: AsyncSession, name: str) -> dict[str, Any]:
    if not name:
        raise bad("Вкажіть назву шаблону")
    found = (await db.execute(select(ContractTemplates).order_by(ContractTemplates.updated_at))).scalars().all()
    if any(x.name.lower() == name.lower() for x in found):
        raise conflict("Такий шаблон уже є")
    first = next((x for x in found if x.id == "sale"), next(x for x in found if x.kind == "contract"))
    x = ContractTemplates(id=str(uuid.uuid4()), kind="contract", name=name, title=first.title, sections=first.sections)
    db.add(x)
    await db.commit()
    return {"id": x.id}


async def seed_templates(db: AsyncSession) -> None:
    """The first texts; what the admin has changed is never touched."""
    names = {"sale": ("contract", "Договір купівлі-продажу"), "addendum": ("addendum", "Додаткова угода")}
    there = set((await db.execute(select(ContractTemplates.id))).scalars())
    for key, (kind, name) in names.items():
        if key not in there:
            db.add(ContractTemplates(id=key, kind=kind, name=name, title=TEXTS[kind]["title"], sections=TEXTS[kind]["sections"]))
    await db.commit()
