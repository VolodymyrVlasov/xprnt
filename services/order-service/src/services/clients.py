"""Rules of «Клієнти»: search, duplicates, links of contacts and companies, merging, the journal of changes."""
import re
import uuid
from datetime import datetime
from typing import Any, Iterable, Optional

from sqlalchemy import ColumnElement, and_, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.client import ClientCompanies, ClientEvents, ClientTabs, CompanyMembers, ContactPoints, Contacts
from src.models.contract import Contracts
from src.models.baf import BafOrders, BafRefunds
from src.models.merged import SuperOrders
from src.models.money import PaymentRefunds
from src.models.order import OrderPayments, Orders
from src.models.user import Users
from src.schemas.clients import (
    Address,
    ClientSearch,
    CompanyHit,
    CompanyInput,
    CompanyOfContact,
    CompanyOut,
    CompanyRow,
    CompanyView,
    ContactHit,
    ContactInput,
    ContactOfCompany,
    ContactOut,
    ContactRow,
    ContactView,
    Duplicate,
    Event,
    MemberInput,
    MergeInput,
    Point,
    Tab,
    TabFilter,
)
from src.services import terms
from src.services.access import aware, email_valid, full_name
from src.services.own_companies import edrpou_valid, iban_valid, rnokpp_valid
from src.services.order_states import DEAD, QUOTES
from src.services.staff import KYIV, bad, conflict, missing, today
from src.utils.phone import normalize_phone, validate_phone

Client = Contacts | ClientCompanies
MODEL = {"contacts": Contacts, "companies": ClientCompanies}
MESSENGERS = ("viber", "telegram", "whatsapp")
NOT_FOUND = {"contacts": "Контакт не знайдено", "companies": "Компанію не знайдено"}
DEFAULT_TABS = [Tab(id="ctab-regular", name="Постійні", kind="contacts", filter=TabFilter(min_orders=5))]


# ---------------------------------------------------------------- cleaning

def fold(s: str) -> str:
    """Text for the search: no case, no quotes, any apostrophe is the same."""
    s = re.sub(r"[«»\"“”„]", " ", s.lower())
    return " ".join(re.sub(r"[ʼ’'`´]", "", s).split())


def digits(s: str) -> str:
    return re.sub(r"\D", "", s)


def contact_key(name: str) -> str:
    """The same for «Імʼя Прізвище» and «Прізвище Імʼя»; one word alone is not enough to look alike."""
    words = sorted(fold(name).split())
    return " ".join(words) if len(words) > 1 else ""


def company_key(name: str) -> str:
    """The name without the legal form."""
    return re.sub(r"^(тов|фоп|го|ат|пп|кп|прат|тзов|бо|осбб) ", "", fold(name))


def clean_phone(text: str) -> str:
    raw = re.sub(r"[\s().-]", "", text)
    if validate_phone(raw):
        return normalize_phone(raw)
    # a free line or a number of another country
    if re.fullmatch(r"0800\d{6}|\+[1-9]\d{7,14}", raw):
        return raw
    raise bad(f"Перевірте номер телефону: {text}")


def clean_email(text: str) -> str:
    email = text.lower()
    if not email_valid(email):
        raise bad(f"Перевірте e-mail: {text}")
    return email


def clean_telegram(text: str) -> str:
    """A public name; a number says that the person has Telegram by the phone."""
    m = re.fullmatch(r"(?:(?:https?://)?t\.me/|@)?([A-Za-z]\w{2,31})", text)
    return f"@{m[1]}" if m else clean_phone(text)


def clean_points(points: Iterable[Point]) -> list[Point]:
    out: list[Point] = []
    for p in points:
        if p.value in ("", "@"):
            continue
        if p.kind == "email":
            value = clean_email(p.value)
        elif p.kind == "telegram":
            value = clean_telegram(p.value)
        elif p.kind == "instagram":
            value = p.value
        else:
            value = clean_phone(p.value)
        if not any(x.kind == p.kind and x.value == value for x in out):
            out.append(Point(kind=p.kind, value=value))
    return out


def clean_addresses(addresses: Iterable[Address]) -> list[dict]:
    out = [a.model_dump(by_alias=True) for a in addresses if a.label]
    main = next((i for i, a in enumerate(out) if a["isDefault"]), 0)
    return [{**a, "isDefault": i == main} for i, a in enumerate(out)]


def clean_company(values: dict[str, Any]) -> dict[str, Any]:
    if code := digits(values.get("code") or ""):
        if not (edrpou_valid(code) or rnokpp_valid(code)):
            raise bad("Перевірте ЄДРПОУ / ІПН")
    if "code" in values:
        values["code"] = code or None
    if "email" in values:
        values["email"] = clean_email(values["email"]) if values["email"] else None
    if "phone" in values:
        values["phone"] = clean_phone(values["phone"]) if values["phone"] else None
    if "iban" in values:
        iban = re.sub(r"\s", "", values["iban"] or "").upper()
        if iban and not iban_valid(iban):
            raise bad("Перевірте IBAN")
        values["iban"] = iban or None
    return values


# ---------------------------------------------------------------- reading

def phone_of(c: Contacts) -> Optional[str]:
    return next((p.value for p in c.points if p.kind == "phone"), None)


async def get_client(db: AsyncSession, kind: str, client_id: uuid.UUID, lock: bool = False) -> Any:
    """A merged record gives the one that was kept; a change needs `lock` and never goes to another record."""
    model = MODEL[kind]
    row = await db.get(model, client_id, with_for_update=lock)
    if row and row.merged_into_id:
        if lock:
            raise conflict(f"«{row.name}» обʼєднано з іншим записом. Оновіть сторінку")
        row = await db.get(model, row.merged_into_id)
    if not row:
        raise missing(NOT_FOUND[kind])
    return row


async def _manager_names(db: AsyncSession, rows: Iterable[Client]) -> dict[uuid.UUID, str]:
    ids = {r.manager_id for r in rows if r.manager_id}
    if not ids:
        return {}
    found = await db.execute(select(Users.id, Users.name, Users.lastname).where(Users.id.in_(ids)))
    return {i: f"{name} {lastname or ''}".strip() for i, name, lastname in found.all()}


# ---------------------------------------------------------------- orders of a client

def _orders_of(kind: str) -> tuple[ColumnElement[bool], ColumnElement[bool]]:
    """Orders of a client, and those the client pays for itself: what a company pays is not a debt of its contact."""
    if kind == "companies":
        return Orders.payer_id == ClientCompanies.id, Orders.payer_id == ClientCompanies.id
    mine = Orders.contact_id == Contacts.id
    return mine, and_(mine, Orders.payer_id.is_(None))


def _of_orders(kind: str, what: Any) -> Any:
    """Counted over the orders of a client; quotes and canceled orders do not count."""
    return select(what).where(_orders_of(kind)[0], Orders.status.not_in((*QUOTES, *DEAD))).correlate(MODEL[kind]).scalar_subquery()


def orders_count(kind: str) -> Any:
    return _of_orders(kind, func.count())


def balance(kind: str) -> Any:
    """Money received less the orders that are paid or already in work: below zero — a debt, above — a prepayment."""
    own, model = _orders_of(kind)[1], MODEL[kind]
    paid = (
        select(func.coalesce(func.sum(OrderPayments.amount), 0))
        .join(Orders, Orders.id == OrderPayments.order_id)
        .where(own, OrderPayments.canceled.is_(None))
        .correlate(model)
        .scalar_subquery()
    )
    taken = (
        select(func.coalesce(func.sum(Orders.total), 0))
        .where(own, Orders.status.not_in((*QUOTES, *DEAD, "pending")))
        .correlate(model)
        .scalar_subquery()
    )
    # what is given back for an order that is not made any more is not a prepayment
    back = (
        select(func.coalesce(func.sum(PaymentRefunds.amount), 0))
        .join(OrderPayments, OrderPayments.id == PaymentRefunds.payment_id)
        .join(Orders, Orders.id == OrderPayments.order_id)
        .where(own, OrderPayments.canceled.is_(None), Orders.status.in_(DEAD))
        .correlate(model)
        .scalar_subquery()
    )
    # paid in BAF for the orders made from the old ones, and what of it went back for the dead ones
    carried = select(func.coalesce(func.sum(Orders.baf_paid), 0)).where(own).correlate(model).scalar_subquery()
    carried_back = (
        select(func.coalesce(func.sum(BafRefunds.amount), 0))
        .join(Orders, Orders.id == BafRefunds.order_id)
        .where(own, Orders.status.in_(DEAD))
        .correlate(model)
        .scalar_subquery()
    )
    return paid + carried - back - carried_back - taken


async def totals(db: AsyncSession, kind: str, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, dict[str, Any]]:
    model = MODEL[kind]
    found = await db.execute(
        select(
            model.id, orders_count(kind), _of_orders(kind, func.coalesce(func.sum(Orders.total), 0)),
            _of_orders(kind, func.max(Orders.created_at)), balance(kind),
        ).where(model.id.in_(list(ids)))
    )
    return {
        i: {"orders_count": n, "orders_sum": total, "last_order_at": last and aware(last), "balance": round(float(left), 2)}
        for i, n, total, last, left in found.all()
    }


async def orders_of(db: AsyncSession, kind: str, client_id: uuid.UUID) -> list[Orders]:
    column = Orders.contact_id if kind == "contacts" else Orders.payer_id
    q = select(Orders).where(column == client_id).order_by(Orders.created_at.desc()).limit(500)
    return list((await db.execute(q)).scalars())


def _common(c: Client, managers: dict[uuid.UUID, str]) -> dict[str, Any]:
    return {
        "id": c.id,
        "name": c.name,
        "manager_name": managers.get(c.manager_id) if c.manager_id else None,
        "duplicate_of": c.duplicate_of_id,
    }


def _full(c: Client, managers: dict[uuid.UUID, str]) -> dict[str, Any]:
    since = aware(c.created_at).astimezone(KYIV).strftime("%m.%Y")
    return {**_common(c, managers), "addresses": c.addresses, "since": since}


def _points(c: Contacts) -> list[Point]:
    return [Point(kind=p.kind, value=p.value) for p in c.points]


def contact_out(c: Contacts, managers: dict[uuid.UUID, str]) -> ContactOut:
    return ContactOut(**_full(c, managers), points=_points(c))


COMPANY_FIELDS = ("full_name", "code", "address", "email", "phone", "iban", "vat", "tax", "edo", "source")


def company_out(c: ClientCompanies, managers: dict[uuid.UUID, str]) -> CompanyOut:
    return CompanyOut(**_full(c, managers), **{k: getattr(c, k) for k in COMPANY_FIELDS})


async def _links(db: AsyncSession, kind: str, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, list[tuple[CompanyMembers, Any]]]:
    """What the records are linked with now, the main one first: companies of contacts, contacts of companies."""
    of_contact = kind == "contacts"
    mine = CompanyMembers.contact_id if of_contact else CompanyMembers.company_id
    other, on, main = (
        (ClientCompanies, CompanyMembers.company_id == ClientCompanies.id, CompanyMembers.is_main)
        if of_contact
        else (Contacts, CompanyMembers.contact_id == Contacts.id, CompanyMembers.is_main_contact)
    )
    found = await db.execute(
        select(CompanyMembers, other)
        .join(other, on)
        .where(mine.in_(list(ids)), CompanyMembers.until.is_(None))
        .order_by(main.desc(), CompanyMembers.created_at, other.id)
    )
    out: dict[uuid.UUID, list[tuple[CompanyMembers, Any]]] = {}
    for m, x in found.all():
        out.setdefault(m.contact_id if of_contact else m.company_id, []).append((m, x))
    return out


async def view(db: AsyncSession, kind: str, c: Any) -> ContactView | CompanyView:
    links = (await _links(db, kind, [c.id])).get(c.id, [])
    managers = await _manager_names(db, [c, *(x for _, x in links)])
    money = (await totals(db, kind, [c.id])).get(c.id, {})
    others = await totals(db, "companies" if kind == "contacts" else "contacts", [x.id for _, x in links])
    contract = terms.card(await terms.valid_of(db, c.id))
    if kind == "contacts":
        companies = [CompanyOfContact(company=company_out(x, managers).model_copy(update=others[x.id]), role=m.role, is_main=m.is_main) for m, x in links]
        return ContactView(**{**contact_out(c, managers).model_dump(), **money, "contract": contract}, companies=companies)
    members = [ContactOfCompany(contact=contact_out(x, managers).model_copy(update=others[x.id]), role=m.role, is_main=m.is_main_contact) for m, x in links]
    return CompanyView(**{**company_out(c, managers).model_dump(), **money, "contract": contract}, members=members)


async def rows(db: AsyncSession, kind: str, found: list[Any]) -> list[Any]:
    links = await _links(db, kind, [c.id for c in found])
    managers = await _manager_names(db, found)
    money = await totals(db, kind, [c.id for c in found])
    under = await terms.valid(db, [c.id for c in found]) if kind == "companies" else {}
    out: list[Any] = []
    for c in found:
        linked = [x.name for _, x in links.get(c.id, [])]
        main, extra = (linked[0] if linked else None), max(0, len(linked) - 1)
        if kind == "contacts":
            has = {p.kind for p in c.points}
            telegram = next((p.value for p in c.points if p.kind == "telegram" and p.value.startswith("@")), None)
            out.append(
                ContactRow(
                    **_common(c, managers),
                    **money[c.id],
                    phone=phone_of(c),
                    messengers=[k for k in MESSENGERS if k in has],
                    telegram=telegram,
                    main_company=main,
                    companies_extra=extra,
                )
            )
        else:
            out.append(
                CompanyRow(
                    **_common(c, managers),
                    **money[c.id],
                    code=c.code,
                    main_contact=main,
                    contacts_extra=extra,
                    source=c.source,
                    edo=c.edo,
                    contract=f"№ {under[c.id].contract.number}" if c.id in under else None,
                )
            )
    return out


# ---------------------------------------------------------------- search

def _has(column: Any, q: str) -> ColumnElement[bool]:
    """Every word of the query, in any order; a query of digits is a part of a phone or a code."""
    number = digits(q)
    words = [number] if len(number) >= 3 and not re.search(r"[^\d\s+()-]", q) else fold(q).split()
    return and_(*(column.contains(w, autoescape=True) for w in words))


def matches(kind: str, q: str) -> ColumnElement[bool]:
    """The record itself or what it is linked with: a contact by its company, a company by its contact."""
    model = MODEL[kind]
    if not fold(q):
        return model.merged_into_id.is_(None)
    mine, theirs, other = (
        (CompanyMembers.contact_id, CompanyMembers.company_id, ClientCompanies)
        if kind == "contacts"
        else (CompanyMembers.company_id, CompanyMembers.contact_id, Contacts)
    )
    linked = exists().where(mine == model.id, theirs == other.id, CompanyMembers.until.is_(None), _has(other.search, q))
    return and_(model.merged_into_id.is_(None), or_(_has(model.search, q), linked))


async def tabs_of(db: AsyncSession, user_id: uuid.UUID) -> list[Tab]:
    row = await db.get(ClientTabs, user_id)
    return [Tab(**t) for t in row.tabs] if row else DEFAULT_TABS


async def filtered(
    db: AsyncSession, user: Users, tab: str, q: str, debt: Optional[str], companies: Optional[str]
) -> tuple[str, ColumnElement[bool]]:
    """The kind of records of a tab and the condition; what is chosen in the panel goes before the saved filter."""
    saved = None if tab in MODEL else next((t for t in await tabs_of(db, user.id) if t.id == tab), None)
    if tab not in MODEL and not saved:
        raise missing("Вкладку не знайдено")
    kind, f = (saved.kind, saved.filter) if saved else (tab, TabFilter())
    # those who are only employees or suppliers are found by the search, not by the journal of clients
    where = [matches(kind, q), MODEL[kind].is_client]
    if f.q:
        where.append(matches(kind, f.q))
    owes = debt or f.balance
    if owes != "all":
        where.append(balance(kind) < 0 if owes == "debt" else balance(kind) > 0)
    if f.min_orders:
        where.append(orders_count(kind) >= f.min_orders)
    linked = companies or f.companies
    if kind == "contacts" and linked != "all":
        has = exists().where(CompanyMembers.contact_id == Contacts.id, CompanyMembers.until.is_(None))
        where.append(has if linked == "with" else ~has)
    return kind, and_(*where)


async def count(db: AsyncSession, kind: str, where: ColumnElement[bool]) -> int:
    return (await db.execute(select(func.count()).select_from(MODEL[kind]).where(where))).scalar_one()


async def portion(db: AsyncSession, kind: str, where: ColumnElement[bool], offset: int, limit: int) -> list[Any]:
    """The newest first."""
    model = MODEL[kind]
    q = select(model).where(where).order_by(model.created_at.desc(), model.id).offset(offset).limit(limit)
    return list((await db.execute(q)).scalars().all())


async def _contact_hits(db: AsyncSession, found: list[Contacts]) -> list[ContactHit]:
    links = await _links(db, "contacts", [c.id for c in found])
    return [
        ContactHit(
            id=c.id,
            name=c.name,
            phone=phone_of(c),
            companies=[x.name for _, x in links.get(c.id, [])],
            duplicate=c.duplicate_of_id is not None,
        )
        for c in found
    ]


async def search(db: AsyncSession, q: str) -> ClientSearch:
    # an employee or a supplier may become a client by an order, but is not offered before a name is typed
    of = lambda kind: matches(kind, q) if fold(q) else and_(matches(kind, q), MODEL[kind].is_client)  # noqa: E731
    contacts = await portion(db, "contacts", of("contacts"), 0, 6)
    companies = await portion(db, "companies", of("companies"), 0, 6)
    links = await _links(db, "companies", [c.id for c in companies])
    return ClientSearch(
        contacts=await _contact_hits(db, contacts),
        companies=[CompanyHit(id=c.id, name=c.name, code=c.code, contacts_count=len(links.get(c.id, []))) for c in companies],
    )


# ---------------------------------------------------------------- duplicates

def near(a: str, b: str) -> bool:
    """Phones that differ by one or two digits."""
    return len(a) == len(b) and sum(x != y for x, y in zip(a, b)) <= 2


def _near_query(phone: str) -> ColumnElement[bool]:
    # of three parts of the number at least one is the same when no more than two digits differ
    parts = [(5, 3), (8, 3), (11, 3)]
    value = ContactPoints.value
    same = or_(*(func.substr(value, at, n) == phone[at - 1 : at - 1 + n] for at, n in parts))
    return and_(ContactPoints.kind == "phone", func.length(value) == len(phone), same)


async def similar(
    db: AsyncSession, kind: str, *, key: str = "", points: Iterable[tuple[str, str]] = (), code: Optional[str] = None,
    exclude: Optional[uuid.UUID] = None,
) -> dict[uuid.UUID, bool]:
    """Ids of records that look the same → whether the phone, e-mail or code is exactly the same; exact ones first."""
    exact: set[uuid.UUID] = set()
    alike: set[uuid.UUID] = set()
    if kind == "contacts":
        for point_kind, value in points:
            if point_kind not in ("phone", "email") and not value.startswith("@"):
                continue
            same = and_(ContactPoints.kind == point_kind, ContactPoints.value == value)
            exact.update((await db.execute(select(ContactPoints.contact_id).where(same))).scalars())
            if point_kind == "phone" and re.fullmatch(r"\+380\d{9}", value):
                close = await db.execute(select(ContactPoints.contact_id, ContactPoints.value).where(_near_query(value)))
                alike.update(i for i, v in close.all() if near(v, value))
    elif code:
        exact.update((await db.execute(select(ClientCompanies.id).where(ClientCompanies.code == code))).scalars())
    model = MODEL[kind]
    if key:
        alike.update((await db.execute(select(model.id).where(model.name_key == key))).scalars())
    ids = (exact | alike) - {exclude}
    if not ids:
        return {}
    alive = await db.execute(
        select(model.id).where(model.id.in_(ids), model.merged_into_id.is_(None)).order_by(model.created_at, model.id)
    )
    return dict(sorted(((i, i in exact) for i in alive.scalars()), key=lambda x: not x[1]))


def _identity(c: Any) -> dict[str, Any]:
    if isinstance(c, Contacts):
        return {"key": c.name_key, "points": {(p.kind, p.value) for p in c.points}}
    return {"key": c.name_key, "code": c.code}


async def mark_duplicate(db: AsyncSession, kind: str, c: Any, before: Optional[dict[str, Any]], ignore: bool) -> None:
    """Compares only what is new in the record, so «Це інша людина» is asked once."""
    now = _identity(c)
    was = before or {}
    new = {"key": now["key"] if now["key"] != was.get("key") else ""}
    if kind == "contacts":
        new["points"] = now["points"] - was.get("points", set())
    else:
        new["code"] = now["code"] if now["code"] != was.get("code") else None
    with db.no_autoflush:
        found = await similar(db, kind, **new, exclude=c.id)
        if not ignore and (same := next((i for i, exact in found.items() if exact), None)):
            other = await db.get(MODEL[kind], same)
            what = "Контакт з такими даними" if kind == "contacts" else "Компанія з таким кодом"
            raise conflict(f"{what} вже є: {other.name}")
        if ignore:
            c.duplicate_of_id = None
        elif found:
            c.duplicate_of_id = next(iter(found))
        elif c.duplicate_of_id and c.duplicate_of_id not in await similar(db, kind, **now, exclude=c.id):
            c.duplicate_of_id = None
    if before is None:
        return
    # those who were like this record may not be any more
    model = MODEL[kind]
    await db.flush()
    for x in (await db.execute(select(model).where(model.duplicate_of_id == c.id))).scalars().all():
        if c.id not in await similar(db, kind, **_identity(x), exclude=x.id):
            x.duplicate_of_id = None


async def duplicates(
    db: AsyncSession, kind: str, name: str, phone: str = "", email: str = "", code: str = "", exclude: Optional[uuid.UUID] = None
) -> list[Duplicate]:
    """For the message while the form is being filled; what is not typed to the end yet is not compared."""
    points = []
    raw = re.sub(r"[\s().-]", "", phone)
    if validate_phone(raw):
        points.append(("phone", normalize_phone(raw)))
    if email_valid(email.strip().lower()):
        points.append(("email", email.strip().lower()))
    key = contact_key(name) if kind == "contacts" else company_key(name)
    found = await similar(db, kind, key=key, points=points, code=digits(code) or None, exclude=exclude)
    ids = list(found)[:3]
    if not ids:
        return []
    model = MODEL[kind]
    by_id = {c.id: c for c in (await db.execute(select(model).where(model.id.in_(ids)))).scalars()}
    links = await _links(db, "contacts", ids) if kind == "contacts" else {}
    return [
        Duplicate(
            id=i,
            name=by_id[i].name,
            phone=phone_of(by_id[i]) if kind == "contacts" else by_id[i].phone,
            code=None if kind == "contacts" else by_id[i].code,
            companies=[x.name for _, x in links.get(i, [])],
            exact=found[i],
        )
        for i in ids
    ]


# ---------------------------------------------------------------- the journal of changes

def log(db: AsyncSession, user: Users, client_id: uuid.UUID, text: str, details: str = "") -> None:
    db.add(ClientEvents(client_id=client_id, author_id=user.id, author=full_name(user), text=text, details=details))


async def history(db: AsyncSession, kind: str, client_id: uuid.UUID) -> list[Event]:
    """Events of the record and of those merged into it, the newest first."""
    c = await get_client(db, kind, client_id)
    model = MODEL[kind]
    merged = await db.execute(select(model.id, model.name).where(model.merged_into_id == c.id))
    names = {i: name for i, name in merged.all()}
    found = await db.execute(
        select(ClientEvents).where(ClientEvents.client_id.in_([c.id, *names])).order_by(ClientEvents.id.desc()).limit(500)
    )
    out = []
    for e in found.scalars():
        source = f"запис «{names[e.client_id]}»" if e.client_id in names else ""
        sub = " · ".join(x for x in (e.details, source) if x)
        out.append(Event(id=str(e.id), at=aware(e.at), author=e.author, text=e.text, sub=sub or None))
    return out


POINT_LABEL = {
    "phone": "Телефон", "email": "Email", "telegram": "Telegram", "viber": "Viber", "whatsapp": "WhatsApp", "instagram": "Instagram",
}
FIELD_LABEL = {
    "name": "Назва", "full_name": "Повна назва", "code": "ЄДРПОУ / ІПН", "address": "Юридична адреса", "email": "Email",
    "phone": "Телефон", "iban": "IBAN", "vat": "Платник ПДВ", "tax": "Система оподаткування", "edo": "Вчасно.ЕДО",
}
TAX = {"single": "єдиний податок", "general": "загальна система"}


def _shown(value: Any) -> str:
    if isinstance(value, bool):
        return "так" if value else "ні"
    return TAX.get(value, str(value)) if value else "—"


def snapshot(c: Any) -> dict[str, str]:
    """Fields as people read them, for «було → стало»."""
    if isinstance(c, Contacts):
        out = {"ПІБ": c.name}
        for kind, label in POINT_LABEL.items():
            out[label] = ", ".join(p.value for p in sorted(c.points, key=lambda p: p.position) if p.kind == kind) or "—"
    else:
        out = {label: _shown(getattr(c, k)) for k, label in FIELD_LABEL.items()}
    main = " (за замовчуванням)"
    out["Адреси доставки"] = "; ".join(a["label"] + (main if a["isDefault"] else "") for a in c.addresses) or "—"
    return out


def changes(before: dict[str, str], after: dict[str, str]) -> str:
    return "; ".join(f"{k}: {before[k]} → {v}" for k, v in after.items() if before[k] != v)


# ---------------------------------------------------------------- writing

def index(c: Any) -> None:
    """What the search and the comparison of names look at."""
    if isinstance(c, Contacts):
        c.name_key = contact_key(c.name)
        words = [c.name, *(p.value for p in c.points), *(digits(p.value) for p in c.points)]
    else:
        c.name_key = company_key(c.name)
        words = [c.name, c.full_name, c.code or "", c.email or "", c.phone or "", digits(c.phone or "")]
    c.search = " ".join(fold(w) for w in dict.fromkeys(words) if w)


def _set_points(c: Contacts, points: list[Point]) -> None:
    old = {(p.kind, p.value): p for p in c.points}
    rows = [old.get((p.kind, p.value)) or ContactPoints(kind=p.kind, value=p.value) for p in points]
    for i, row in enumerate(rows):
        row.position = i
    c.points = rows


def write(c: Any, body: ContactInput | CompanyInput) -> None:
    """Checks and writes what is sent."""
    sent = body.model_fields_set - {"ignore_duplicates", "lastname"}
    if "name" in sent and body.name:
        c.name = body.name
    if not c.name:
        raise bad("Вкажіть імʼя контакту" if isinstance(c, Contacts) else "Вкажіть назву компанії")
    if "addresses" in sent:
        c.addresses = clean_addresses(body.addresses)
    if isinstance(c, Contacts):
        if "points" in sent:
            _set_points(c, clean_points(body.points))
    else:
        for k, v in clean_company(body.model_dump(include=sent - {"name", "addresses"})).items():
            setattr(c, k, v)
    index(c)


async def create(db: AsyncSession, user: Users, kind: str, body: ContactInput | CompanyInput) -> Any:
    if kind == "contacts":
        c: Any = Contacts(id=uuid.uuid4(), name="", manager_id=user.id, points=[], addresses=[])
    else:
        c = ClientCompanies(id=uuid.uuid4(), name="", manager_id=user.id, addresses=[], full_name="", address="", edo=False)
    write(c, body)
    await mark_duplicate(db, kind, c, None, body.ignore_duplicates)
    db.add(c)
    await db.flush()
    log(db, user, c.id, "Контакт створено" if kind == "contacts" else "Компанію створено")
    return c


async def change(db: AsyncSession, user: Users, kind: str, client_id: uuid.UUID, body: ContactInput | CompanyInput) -> Any:
    c = await get_client(db, kind, client_id, lock=True)
    from src.services import people

    before, was = snapshot(c), _identity(c)
    e = await people.employee_of(db, c.id) if kind == "contacts" else None
    main = people.identity(c) if e else {}
    with db.no_autoflush:
        write(c, body)
        if e:
            await people.write_user(db, user, e, c, main, body.lastname)
        await mark_duplicate(db, kind, c, was, body.ignore_duplicates)
        await people.rename_supplier(db, kind, c)
    if diff := changes(before, snapshot(c)):
        log(db, user, c.id, "Змінено дані", diff)
    await db.commit()
    return c


# ---------------------------------------------------------------- links

async def _active(db: AsyncSession, column: Any, client_id: uuid.UUID) -> list[CompanyMembers]:
    found = await db.execute(
        select(CompanyMembers)
        .where(column == client_id, CompanyMembers.until.is_(None))
        .order_by(CompanyMembers.created_at, CompanyMembers.contact_id, CompanyMembers.company_id)
    )
    return list(found.scalars().all())


async def _one_main(db: AsyncSession, contact_id: uuid.UUID, company_id: uuid.UUID, chosen: Optional[CompanyMembers] = None,
                    main: Optional[bool] = None, main_contact: Optional[bool] = None) -> None:
    """Exactly one main company of a contact and one main contact of a company, while there are any."""
    await db.flush()
    for column, client_id, flag, wanted in (
        (CompanyMembers.contact_id, contact_id, "is_main", main),
        (CompanyMembers.company_id, company_id, "is_main_contact", main_contact),
    ):
        links = await _active(db, column, client_id)
        if not links:
            continue
        first = next((m for m in links if getattr(m, flag)), links[0])
        winner = chosen if wanted and chosen in links else first
        for m in links:
            setattr(m, flag, m is winner)
    await db.flush()


async def set_member(db: AsyncSession, user: Users, body: MemberInput) -> CompanyMembers:
    contact = await get_client(db, "contacts", body.contact_id, lock=True)
    company = await get_client(db, "companies", body.company_id, lock=True)
    m = await db.get(CompanyMembers, (contact.id, company.id))
    if body.until:
        if not m or m.until:
            raise conflict("Звʼязок уже завершено")
        if len(await _active(db, CompanyMembers.company_id, company.id)) == 1:
            raise conflict("Це єдиний контакт компанії. Спершу привʼяжіть інший")
        m.until, m.is_main, m.is_main_contact = body.until, False, False
        log(db, user, contact.id, f"Відвʼязано від компанії «{company.name}»")
        log(db, user, company.id, f"Відвʼязано контакт «{contact.name}»")
    elif not m or m.until:
        if not m:
            m = CompanyMembers(contact_id=contact.id, company_id=company.id, is_main=False, is_main_contact=False)
            db.add(m)
        m.role, m.since, m.until = body.role or m.role or "контактна особа", today(), None
        log(db, user, contact.id, f"Привʼязано до компанії «{company.name}»", m.role)
        log(db, user, company.id, f"Привʼязано контакт «{contact.name}»", m.role)
    elif body.role and body.role != m.role:
        diff = f"{m.role} → {body.role}"
        log(db, user, contact.id, f"Змінено роль у компанії «{company.name}»", diff)
        log(db, user, company.id, f"Змінено роль контакту «{contact.name}»", diff)
        m.role = body.role
    if body.is_main and not m.is_main and not m.until:
        log(db, user, contact.id, f"Основна компанія: «{company.name}»")
    if body.is_main_contact and not m.is_main_contact and not m.until:
        log(db, user, company.id, f"Основний контакт: «{contact.name}»")
    await _one_main(db, contact.id, company.id, m, body.is_main, body.is_main_contact)
    return m


# ---------------------------------------------------------------- merging

MERGE_FIELDS = {"contacts": {"name", "phone", "email", "manager"}, "companies": {"name", "code", "email", "phone", "iban", "manager"}}
MERGE_LABEL = {"name": "імʼя", "phone": "телефон", "email": "email", "code": "код", "iban": "IBAN", "manager": "менеджер"}


def _merge_points(keep: Contacts, drop: Contacts, taken: set[str]) -> None:
    """Everything both have; the chosen phone and e-mail go first."""
    points = [*_points(keep), *_points(drop)]
    first = [
        next((p for p in _points(drop if kind in taken else keep) if p.kind == kind), None) for kind in ("phone", "email")
    ]
    out: list[Point] = []
    for p in [*(p for p in first if p), *points]:
        if p not in out:
            out.append(p)
    _set_points(keep, out)


async def _move_contracts(db: AsyncSession, kind: str, keep_id: uuid.UUID, drop_id: uuid.UUID) -> None:
    """Contracts and super-orders. A buyer has one contract at most, and the program does not choose which one is right."""
    from src.services.contracts import live_of

    live = await live_of(db, [keep_id, drop_id])
    if len(live) == 2:
        numbers = " і ".join(f"№ {c.number}" for c in live.values())
        raise conflict(f"В обох записів є договір: {numbers}. Спершу завершіть або видаліть один")
    for model in (Contracts, SuperOrders):
        column = model.contact_id if kind == "contacts" else model.payer_id
        await db.execute(update(model).where(column == drop_id).values({column: keep_id}))


async def _move_links(db: AsyncSession, kind: str, keep_id: uuid.UUID, drop_id: uuid.UUID) -> int:
    """Everything that refers to a client."""
    await _move_contracts(db, kind, keep_id, drop_id)
    link = Orders.contact_id if kind == "contacts" else Orders.payer_id
    await db.execute(update(Orders).where(link == drop_id).values({link: keep_id}))
    old = BafOrders.contact_id if kind == "contacts" else BafOrders.company_id
    await db.execute(update(BafOrders).where(old == drop_id).values({old: keep_id}))
    if kind == "contacts":
        from src.services import chats

        await chats.merged(db, keep_id, drop_id)
    mine, other, main_there = (
        ("contact_id", "company_id", "is_main_contact") if kind == "contacts" else ("company_id", "contact_id", "is_main")
    )
    column = getattr(CompanyMembers, mine)
    kept = {getattr(m, other): m for m in (await db.execute(select(CompanyMembers).where(column == keep_id))).scalars()}
    moved = 0
    for m in (await db.execute(select(CompanyMembers).where(column == drop_id))).scalars().all():
        row = kept.get(getattr(m, other))
        if not row:
            row = CompanyMembers(
                **{mine: keep_id, other: getattr(m, other)}, role=m.role, since=m.since, until=m.until,
                created_at=m.created_at, is_main=False, is_main_contact=False,
            )
            db.add(row)
            moved += m.until is None
        elif row.until and not m.until:
            row.role, row.since, row.until = m.role, m.since, None
            moved += 1
        if getattr(m, main_there):
            setattr(row, main_there, True)
        await db.delete(m)
    await db.flush()
    for m in await _active(db, column, keep_id):
        await _one_main(db, m.contact_id, m.company_id)
    return moved


async def merge(db: AsyncSession, user: Users, kind: str, body: MergeInput) -> Any:
    if body.keep_id == body.merge_id:
        raise bad("Виберіть два різні записи")
    if set(body.fields) - MERGE_FIELDS[kind]:
        raise bad("Такого поля немає в цьому записі")
    # always in the same order, so two merges of one pair do not wait for each other
    pair = {i: await get_client(db, kind, i, lock=True) for i in sorted((body.keep_id, body.merge_id))}
    keep, drop = pair[body.keep_id], pair[body.merge_id]
    from src.services import people

    taken = set(body.fields)
    e = await people.merge_roles(db, user, kind, keep, drop)
    if e:
        # the sign-in of an employee never changes by a merge
        same = {"name", "phone", "email"}
        taken = taken - same if people.identity(keep)["name"] == full_name(e.user) else taken | same
    before = snapshot(keep)

    if "name" in taken:
        keep.name = drop.name
    if "manager" in taken:
        keep.manager_id = drop.manager_id
    if kind == "contacts":
        _merge_points(keep, drop, taken)
    else:
        for k in ("code", "email", "phone", "iban"):
            if k in taken:
                setattr(keep, k, getattr(drop, k))
        # what nobody chooses is only filled in
        for k in ("full_name", "address", "vat", "tax"):
            if getattr(keep, k) in (None, ""):
                setattr(keep, k, getattr(drop, k))
        keep.edo = keep.edo or drop.edo
    labels = {a["label"] for a in keep.addresses}
    keep.addresses = clean_addresses(Address(**a) for a in [*keep.addresses, *(a for a in drop.addresses if a["label"] not in labels)])
    if e:
        main = {"phone": e.user.phone1, "email": e.user.email}
        rank = lambda p: main.get(p.kind) != p.value  # noqa: E731
        keep.name = full_name(e.user)
        _set_points(keep, sorted(_points(keep), key=rank))
    index(keep)
    await people.rename_supplier(db, kind, keep)

    model = MODEL[kind]
    moved = await _move_links(db, kind, keep.id, drop.id)
    drop.merged_into_id, drop.duplicate_of_id = keep.id, None
    await db.flush()
    await db.execute(update(model).where(model.merged_into_id == drop.id).values(merged_into_id=keep.id))
    await db.execute(update(model).where(model.duplicate_of_id == drop.id, model.id != keep.id).values(duplicate_of_id=keep.id))
    if keep.duplicate_of_id == drop.id:
        keep.duplicate_of_id = None

    linked = "компаній" if kind == "contacts" else "контактів"
    details = [
        f"взято з «{drop.name}»: {', '.join('назва' if f == 'name' and kind == 'companies' else MERGE_LABEL[f] for f in MERGE_LABEL if f in taken)}" if taken else "",
        changes(before, snapshot(keep)),
        f"перенесено {linked}: {moved}" if moved else "",
    ]
    log(db, user, drop.id, f"Обʼєднано в «{keep.name}»")
    log(db, user, keep.id, f"Обʼєднано з «{drop.name}»", "; ".join(x for x in details if x))
    await db.commit()
    return keep


async def save_tabs(db: AsyncSession, user: Users, tabs: list[Tab]) -> list[Tab]:
    if len({t.id for t in tabs} | set(MODEL)) != len(tabs) + len(MODEL):
        raise bad("Вкладки не можуть повторюватись")
    tabs = [t.model_copy(update={"order": i}) for i, t in enumerate(tabs)]
    row = await db.get(ClientTabs, user.id)
    values = [t.model_dump(by_alias=True) for t in tabs]
    if row:
        row.tabs = values
    else:
        db.add(ClientTabs(user_id=user.id, tabs=values))
    await db.commit()
    return tabs
