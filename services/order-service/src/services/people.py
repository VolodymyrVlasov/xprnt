"""One card of a person or a company with several roles: a client, an employee, a supplier.

The card is in `contacts` or `client_companies`. The client role is its flag, the supplier role — a row of the dictionary
of suppliers, the employee role — a row of `employees`. The name, the main phone and the main e-mail of an employee are
also in `users`, where the sign-in looks: a change in one place is written to the other.
"""
import uuid
from typing import Any, Iterable, Optional

from fastapi import HTTPException, status
from sqlalchemy import extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import Base
from src.models.client import ClientCompanies, Contacts
from src.models.nomenclature import NomItems
from src.models.office import DictionaryRows
from src.models.production import WorkNorms
from src.models.staff import Employees, Shifts, UserSessions
from src.models.stock import StockAliases, StockDocs
from src.models.user import Users
from src.schemas.clients import CardRoles, Point, SupplierCard, SupplierRow, Supply
from src.services import clients
from src.services.access import aware, full_name, role_of
from src.services.rights import has_right
from src.services.staff import bad, check_contacts, conflict, today

LINK = {"contacts": DictionaryRows.contact_id, "companies": DictionaryRows.company_id}
SUPPLIER_EXISTS = "Постачальник з такою назвою вже є"
ONE_ROLE = "Потрібна хоча б одна роль"


def forbidden(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, detail)


# ---------------------------------------------------------------- what the card is

async def employee_of(db: AsyncSession, contact_id: uuid.UUID) -> Optional[Employees]:
    return (await db.execute(select(Employees).where(Employees.contact_id == contact_id))).scalar_one_or_none()


async def supplier_of(db: AsyncSession, kind: str, client_id: uuid.UUID) -> Optional[DictionaryRows]:
    return (await db.execute(select(DictionaryRows).where(LINK[kind] == client_id))).scalar_one_or_none()


async def card_extras(db: AsyncSession, user: Users, kind: str, c: Any) -> dict[str, Any]:
    """What the card shows besides the data of a client."""
    e = await employee_of(db, c.id) if kind == "contacts" else None
    s = await supplier_of(db, kind, c.id)
    has = (("client", c.is_client), ("employee", e), ("supplier", s))
    out: dict[str, Any] = {"roles": [name for name, on in has if on], "supplier": await _supplier_card(db, user, s) if s else None}
    if e:
        out |= {"employee_id": e.id, "lastname": e.user.lastname or "", "locked": await _locked(db, user, e)}
    return out


async def _locked(db: AsyncSession, user: Users, e: Employees) -> list[str]:
    if role_of(user) == "admin":
        return []
    if not await has_right(db, user, "employees"):
        return ["name", "phone", "email"]
    return ["phone", "email"] if e.user.is_active else []


async def where_used(db: AsyncSession, model: Any, id_: Any, skip: Iterable[str] = ()) -> Optional[str]:
    """The first table that refers to a record; found by the foreign keys, so a section added later is seen too."""
    table = model.__table__
    for other in Base.metadata.tables.values():
        if other.name in skip:
            continue
        for column in other.columns:
            if column.name == "duplicateOfId" or not any(f.column.table is table for f in column.foreign_keys):
                continue
            if (await db.execute(select(column).where(column == id_).limit(1))).first():
                return other.name
    return None


# ---------------------------------------------------------------- an employee and the card

def identity(c: Contacts) -> dict[str, str]:
    """What `users` keeps a copy of."""
    main = lambda kind: next((p.value for p in sorted(c.points, key=lambda p: p.position) if p.kind == kind), "")  # noqa: E731
    return {"name": c.name, "phone": main("phone"), "email": main("email"), "telegram": main("telegram")}


async def flag_duplicate(db: AsyncSession, kind: str, c: Any) -> None:
    """Records that look alike are only marked: a person decides whether to join them."""
    now = clients._identity(c)
    with db.no_autoflush:
        found = await clients.similar(db, kind, **now, exclude=c.id)
    c.duplicate_of_id = next(iter(found), None)


def _telegram(text: str) -> str:
    try:
        return clients.clean_telegram(text)
    except HTTPException:
        return ""


async def write_card(db: AsyncSession, author: Optional[Users], e: Employees, u: Users, was: Optional[dict[str, str]] = None) -> Contacts:
    """The card of an employee as `users` has it; made when there is none. `was` — the main points before the change:
    they give way to the new ones, everything else on the card stays. Without commit."""
    c = await db.get(Contacts, e.contact_id) if e.contact_id else None
    new = c is None
    if new:
        c = Contacts(id=uuid.uuid4(), name="", points=[], addresses=[], is_client=False, manager_id=None)
    before = {} if new else clients.snapshot(c)
    known = clients._identity(c)
    c.name = full_name(u)
    points = clients._points(c)
    for kind, value in (("phone", u.phone1 or ""), ("email", u.email or ""), ("telegram", _telegram(u.telegram or ""))):
        old = (was or {}).get(kind, "")
        if value != old:
            points = [p for p in points if p.kind != kind or p.value not in (old, value)]
            if value:
                points.insert(0, Point(kind=kind, value=value))
    clients._set_points(c, points)
    clients.index(c)
    if new:
        await flag_duplicate(db, "contacts", c)
        db.add(c)
        await db.flush()
        e.contact_id = c.id
    elif clients._identity(c) != known and not c.duplicate_of_id:
        await flag_duplicate(db, "contacts", c)
    if author and new:
        clients.log(db, author, c.id, "Контакт створено", "працівник")
    elif author and (diff := clients.changes(before, clients.snapshot(c))):
        clients.log(db, author, c.id, "Змінено дані", diff)
    return c


async def write_user(db: AsyncSession, me: Users, e: Employees, c: Contacts, was: dict[str, str], lastname: Optional[str]) -> None:
    """After a change of the card of an employee: the same name, phone and e-mail for the sign-in. Without commit."""
    now, u = identity(c), e.user
    locked = await _locked(db, me, e) if now != was else []
    if now["name"] != was["name"] and "name" in locked:
        raise forbidden("Імʼя працівника змінює той, хто має доступ до розділу «Працівники»")
    if any(now[k] != was[k] and k in locked for k in ("phone", "email")):
        raise forbidden(
            "Телефон і e-mail працівника змінює той, хто має доступ до розділу «Працівники»" if "name" in locked
            else "E-mail і телефон людини, яка входить у систему, змінює адміністратор"
        )
    if now["name"] != was["name"] or lastname is not None and lastname != (u.lastname or ""):
        first, last = _split(now["name"], lastname)
        if not first or not last:
            raise bad("Вкажіть імʼя й прізвище")
        u.name, u.lastname = first, last
    if now["email"] != was["email"]:
        if u.is_active and not now["email"]:
            raise bad("Для входу в систему потрібен e-mail")
        await check_contacts(db, u.id, now["email"], "")
        u.email = now["email"] or None
    if now["phone"] != was["phone"]:
        await check_contacts(db, u.id, "", now["phone"])
        u.phone1 = now["phone"] or None
    if now["telegram"] != was["telegram"]:
        u.telegram = now["telegram"] or None


def _split(name: str, lastname: Optional[str]) -> tuple[str, str]:
    """The surname is sent apart; without it the first word is the name."""
    if lastname and name.endswith(f" {lastname}"):
        return name.removesuffix(lastname).strip(), lastname
    first, _, last = name.partition(" ")
    return first, last.strip()


async def drop_employee(db: AsyncSession, me: Users, e: Employees) -> None:
    """Takes the role away while nothing in the program remembers the person, for one added by mistake."""
    if e.id == me.id:
        raise conflict("Не можна прибрати роль працівника в себе")
    c, u = await db.get(Contacts, e.contact_id), e.user
    if not c.is_client and not await supplier_of(db, "contacts", c.id):
        raise conflict(ONE_ROLE)
    own = {UserSessions.__tablename__, Shifts.__tablename__, Employees.__tablename__}
    if await where_used(db, Employees, e.id, own) or await where_used(db, Users, u.id, own):
        raise conflict("Людина вже працювала в системі, на неї посилається історія. Вимкніть вхід і виберіть «Не планується»")
    for model, column in ((UserSessions, UserSessions.user_id), (Shifts, Shifts.employee_id)):
        for row in (await db.execute(select(model).where(column == e.id))).scalars():
            await db.delete(row)
    for norm in (await db.execute(select(WorkNorms))).scalars():
        if str(e.id) in norm.people:
            norm.people = {k: v for k, v in norm.people.items() if k != str(e.id)}
    await db.flush()
    await db.delete(e)
    await db.flush()
    await db.delete(u)
    clients.log(db, me, c.id, "Знято роль «Працівник»")
    await db.commit()


# ---------------------------------------------------------------- suppliers

async def _check_name(db: AsyncSession, name: str, except_: Optional[str] = None) -> None:
    rows = await db.execute(select(DictionaryRows.id, DictionaryRows.name).where(DictionaryRows.dictionary == "suppliers"))
    if any(n.strip().lower() == name.strip().lower() and i != except_ for i, n in rows.all()):
        raise conflict(SUPPLIER_EXISTS)


async def make_supplier(db: AsyncSession, kind: str, c: Any) -> DictionaryRows:
    await _check_name(db, c.name)
    last = select(func.max(DictionaryRows.position)).where(DictionaryRows.dictionary == "suppliers")
    position = (await db.execute(last)).scalar()
    link = {"contact_id" if kind == "contacts" else "company_id": c.id}
    s = DictionaryRows(id=str(uuid.uuid4()), dictionary="suppliers", name=c.name, position=0 if position is None else position + 1, **link)
    db.add(s)
    await db.flush()
    return s


async def rename_supplier(db: AsyncSession, kind: str, c: Any) -> None:
    """The dictionary has the name of the card. Without commit."""
    s = await supplier_of(db, kind, c.id)
    if s and s.name != c.name:
        await _check_name(db, c.name, s.id)
        s.name = c.name


async def supplier_card(db: AsyncSession, s: DictionaryRows, author: Optional[Users] = None) -> ClientCompanies:
    """A company for a supplier entered by its name only. Without commit."""
    c = ClientCompanies(id=uuid.uuid4(), name=s.name, full_name="", address="", addresses=[], edo=False, is_client=False)
    clients.index(c)
    await flag_duplicate(db, "companies", c)
    db.add(c)
    await db.flush()
    s.company_id = c.id
    if author:
        clients.log(db, author, c.id, "Компанію створено", "постачальник")
    return c


async def rename_card(db: AsyncSession, s: DictionaryRows, author: Users) -> None:
    """After a change of the name in the dictionary. Without commit."""
    kind = "contacts" if s.contact_id else "companies"
    c = await db.get(clients.MODEL[kind], s.contact_id or s.company_id)
    if not c or c.name == s.name:
        return
    if kind == "contacts" and await employee_of(db, c.id):
        raise conflict(f"«{c.name}» — працівник: імʼя змінюють у його картці")
    clients.log(db, author, c.id, "Змінено дані", f"Назва: {c.name} → {s.name}")
    c.name = s.name
    clients.index(c)


async def forget_supplier(db: AsyncSession, kind: str, client_id: uuid.UUID) -> None:
    """After its row of the dictionary is gone: a card nobody needs goes too, the rest becomes a client. Without commit."""
    await db.flush()
    model = clients.MODEL[kind]
    c = await db.get(model, client_id)
    if not c or c.is_client or kind == "contacts" and await employee_of(db, c.id):
        return
    if await where_used(db, model, c.id, ("contact_points",)):
        c.is_client = True
        return
    for x in (await db.execute(select(model).where(model.duplicate_of_id == c.id))).scalars():
        x.duplicate_of_id = None
    await db.flush()
    await db.delete(c)


async def used_supplier(db: AsyncSession, supplier_id: str) -> Optional[str]:
    if (await db.execute(select(NomItems.id).where(NomItems.supplier_id == supplier_id).limit(1))).first():
        return "стоїть у позиціях номенклатури"
    if (await db.execute(select(StockDocs.id).where(StockDocs.supplier_id == supplier_id).limit(1))).first():
        return "стоїть у надходженнях складу"
    return None


async def set_roles(db: AsyncSession, me: Users, kind: str, client_id: uuid.UUID, b: CardRoles) -> Any:
    """«Клієнт» and «Постачальник»; «Працівник» is given in «Робота» (routes/employees.py)."""
    c = await clients.get_client(db, kind, client_id, lock=True)
    s = await supplier_of(db, kind, c.id)
    employee = kind == "contacts" and await employee_of(db, c.id) is not None
    client = c.is_client if b.client is None else b.client
    supplier = s is not None if b.supplier is None else b.supplier
    if not (client or supplier or employee):
        raise conflict(ONE_ROLE)
    if supplier and not s:
        await make_supplier(db, kind, c)
        clients.log(db, me, c.id, "Додано роль «Постачальник»")
    elif s and not supplier:
        if used := await used_supplier(db, s.id):
            raise conflict(f"«{c.name}» {used}")
        await db.delete(s)
        clients.log(db, me, c.id, "Знято роль «Постачальник»")
    if client != c.is_client:
        if not client:
            own = ("contact_points", "company_members", Employees.__tablename__, DictionaryRows.__tablename__)
            if await where_used(db, clients.MODEL[kind], c.id, own):
                raise conflict("У картки є замовлення, договори або чати: роль «Клієнт» лишається")
        c.is_client = client
        clients.log(db, me, c.id, "Додано роль «Клієнт»" if client else "Знято роль «Клієнт»")
    await db.commit()
    return c


async def merge_roles(db: AsyncSession, me: Users, kind: str, keep: Any, drop: Any) -> Optional[Employees]:
    """Everything the two records are goes to the one that stays. Gives the employee among them. Without commit."""
    e = None
    if kind == "contacts":
        mine, other = await employee_of(db, keep.id), await employee_of(db, drop.id)
        if mine and other:
            raise conflict("Обидва записи — працівники, їх не обʼєднують")
        e = mine or other
        if e and not await has_right(db, me, "employees"):
            raise forbidden("Картку працівника обʼєднує той, хто має доступ до розділу «Працівники»")
        if e:
            e.contact_id = keep.id
    keep.is_client = keep.is_client or drop.is_client
    s, old = await supplier_of(db, kind, keep.id), await supplier_of(db, kind, drop.id)
    if old and s:
        for x in (await db.execute(select(NomItems).where(NomItems.supplier_id == old.id))).scalars():
            x.supplier_id = s.id
        for d in (await db.execute(select(StockDocs).where(StockDocs.supplier_id == old.id))).scalars():
            d.supplier_id = s.id
        # what a name in a waybill means: the choice of the record that stays is the right one
        known = {a.text for a in (await db.execute(select(StockAliases).where(StockAliases.supplier_id == s.id))).scalars()}
        for a in (await db.execute(select(StockAliases).where(StockAliases.supplier_id == old.id))).scalars().all():
            if a.text not in known:
                db.add(StockAliases(supplier_id=s.id, text=a.text, item_id=a.item_id, size_id=a.size_id, per_pack=a.per_pack))
            await db.delete(a)
        await db.flush()
        await db.delete(old)
    elif old:
        setattr(old, "contact_id" if kind == "contacts" else "company_id", keep.id)
    await db.flush()
    return e


# ---------------------------------------------------------------- the list of suppliers

def _receipts() -> Any:
    return (StockDocs.type == "receipt", StockDocs.state == "posted")


async def _supplier_card(db: AsyncSession, user: Users, s: DictionaryRows) -> SupplierCard:
    items = select(func.count()).select_from(NomItems).where(NomItems.supplier_id == s.id)
    mine = (*_receipts(), StockDocs.supplier_id == s.id)
    n, last = (await db.execute(select(func.count(), func.max(StockDocs.at)).where(*mine))).one()
    total = None
    if await has_right(db, user, "fin:finance"):
        year = select(func.coalesce(func.sum(StockDocs.amount), 0)).where(*mine, extract("year", StockDocs.at) == today().year)
        total = float((await db.execute(year)).scalar_one())
    return SupplierCard(
        id=s.id, items=(await db.execute(items)).scalar_one(), receipts=n, last_at=last and aware(last), year_sum=total,
    )


async def suppliers(db: AsyncSession, q: str) -> list[SupplierRow]:
    """«Постачальники»: companies and people, in the order of the dictionary."""
    query = select(DictionaryRows).where(DictionaryRows.dictionary == "suppliers").order_by(DictionaryRows.position, DictionaryRows.id)
    found = list((await db.execute(query)).scalars())
    items = dict((await db.execute(select(NomItems.supplier_id, func.count()).group_by(NomItems.supplier_id))).tuples().all())
    last = select(StockDocs.supplier_id, func.max(StockDocs.at)).where(*_receipts()).group_by(StockDocs.supplier_id)
    receipts = dict((await db.execute(last)).tuples().all())
    cards: dict[uuid.UUID, Any] = {}
    main: dict[uuid.UUID, Optional[str]] = {}
    for kind, ids in (("contacts", [s.contact_id for s in found]), ("companies", [s.company_id for s in found])):
        model = clients.MODEL[kind]
        where = [model.id.in_([i for i in ids if i])]
        if q:
            where.append(clients.matches(kind, q))
        rows = list((await db.execute(select(model).where(*where))).scalars())
        cards |= {c.id: c for c in rows}
        if kind == "companies":
            main = {i: links[0][1].name for i, links in (await clients._links(db, kind, [c.id for c in rows])).items()}
    out = []
    for s in found:
        id_ = s.contact_id or s.company_id
        if not (c := cards.get(id_)):
            continue
        person = s.contact_id is not None
        out.append(SupplierRow(
            id=s.id, kind="contacts" if person else "companies", client_id=id_, name=c.name, is_client=c.is_client,
            phone=clients.phone_of(c) if person else c.phone, main_contact=None if person else main.get(id_),
            items=items.get(s.id, 0), last_at=(at := receipts.get(s.id)) and aware(at),
        ))
    return out


async def supplies(db: AsyncSession, user: Users, kind: str, client_id: uuid.UUID) -> list[Supply]:
    """«Поставки» of a card, the newest first."""
    s = await supplier_of(db, kind, client_id)
    if not s:
        return []
    money = await has_right(db, user, "fin:finance")
    q = select(StockDocs).where(StockDocs.type == "receipt", StockDocs.state != "canceled", StockDocs.supplier_id == s.id)
    found = (await db.execute(q.order_by(StockDocs.at.desc()).limit(200))).scalars()
    return [
        Supply(id=d.id, number=d.number, at=aware(d.at), state=d.state, invoice_no=d.invoice_no, summary=d.summary, amount=d.amount if money else None)
        for d in found
    ]


# ---------------------------------------------------------------- cards of those who had none

async def make_missing_cards(db: AsyncSession) -> None:
    """Employees and suppliers entered before the cards had roles. Runs at every start; nothing is joined by itself:
    a card with the phone, e-mail or name of another one only gets the mark of a duplicate."""
    for e in (await db.execute(select(Employees).where(Employees.contact_id.is_(None)).order_by(Employees.created_at))).scalars().all():
        await write_card(db, None, e, e.user)
    lonely = select(DictionaryRows).where(
        DictionaryRows.dictionary == "suppliers", DictionaryRows.company_id.is_(None), DictionaryRows.contact_id.is_(None)
    )
    for s in (await db.execute(lonely.order_by(DictionaryRows.position))).scalars().all():
        await supplier_card(db, s)
    await db.commit()
