"""Old orders of BAF and new ones made from them; what the import needs to know about the records already here.

An old order is only read. Turned into a new one, it is a usual order with a mark: what was paid in BAF is received,
but is neither a payment nor a receipt here.
"""
import uuid
from decimal import Decimal
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.baf import BafImports, BafLinks, BafOrders
from src.models.client import ClientCompanies, CompanyMembers, Contacts
from src.models.order import Orders
from src.models.user import Users
from src.schemas.baf import BafIndex, BafOrderView, ImportInfo, IndexCompany, IndexContact, IndexGroup, IndexItem, IndexSupplier
from src.schemas.order import RelatedDoc
from src.services import nomenclature as nom
from src.services.access import aware
from src.services.office import suppliers
from src.services.order_base import METHOD, cents, log, money_text
from src.services.order_money import baf_method, baf_refunds, follow_money
from src.services.staff import KYIV, conflict, missing

OPEN_LIMIT = 500


def date_text(o: BafOrders) -> str:
    return aware(o.at).astimezone(KYIV).strftime("%Y-%m-%dT%H:%M")


# ---------------------------------------------------------------- what is here already

async def index(db: AsyncSession) -> BafIndex:
    """The wizard recognises records by it and shows what will happen to every row."""
    codes: dict[tuple[str, str], list[str]] = {}
    for x in (await db.execute(select(BafLinks))).scalars():
        codes.setdefault((x.kind, x.ref), []).append(x.code)
    contacts = list((await db.execute(select(Contacts))).scalars())
    companies = list((await db.execute(select(ClientCompanies))).scalars())
    # the codes of a record joined with another one belong to the one that was kept
    for kind, rows in (("contact", contacts), ("company", companies)):
        for c in rows:
            if c.merged_into_id:
                codes.setdefault((kind, str(c.merged_into_id)), []).extend(codes.pop((kind, str(c.id)), []))
    of: dict[uuid.UUID, list[uuid.UUID]] = {}
    for m in (await db.execute(select(CompanyMembers).where(CompanyMembers.until.is_(None)))).scalars():
        of.setdefault(m.contact_id, []).append(m.company_id)
    items = await nom.load_items(db)
    groups = await nom.load_groups(db)
    nodes = await nom.load_nodes(db)
    old = (await db.execute(select(BafOrders.number, BafOrders.day))).all()
    return BafIndex(
        contacts=[
            IndexContact(
                id=c.id, name=c.name, phones=[p.value for p in c.points if p.kind == "phone"],
                emails=[p.value for p in c.points if p.kind == "email"], baf_codes=codes.get(("contact", str(c.id)), []),
                company_ids=of.get(c.id, []),
            )
            for c in contacts if not c.merged_into_id
        ],
        companies=[
            IndexCompany(id=c.id, name=c.name, code=c.code, baf_codes=codes.get(("company", str(c.id)), []))
            for c in companies if not c.merged_into_id
        ],
        items=[IndexItem(id=i.id, name=i.name, article=i.article, group_id=i.group_id, baf_code=i.baf_code) for i in items],
        groups=[IndexGroup(id=g.id, name=nodes[g.id].name, unit=g.unit) for g in groups.values()],
        suppliers=[IndexSupplier(id=s.id, name=s.name) for s in await suppliers(db)],
        orders=[f"{number}|{day.isoformat()}" for number, day in old],
    )


async def imports(db: AsyncSession) -> list[ImportInfo]:
    rows = (await db.execute(select(BafImports).order_by(BafImports.at.desc()).limit(50))).scalars().all()
    last = next((x.id for x in rows if not x.undone_at), None)
    return [
        ImportInfo(
            id=x.id, at=aware(x.at), author=x.author, files=x.files, undone_at=x.undone_at and aware(x.undone_at),
            undone_by=x.undone_by, can_undo=x.id == last, **{k: x.result[k] for k in ("clients", "suppliers", "items", "orders")},
        )
        for x in rows
    ]


# ---------------------------------------------------------------- old orders

async def views(db: AsyncSession, rows: list[BafOrders]) -> list[BafOrderView]:
    companies = {
        c.id: c for c in (await db.execute(select(ClientCompanies).where(ClientCompanies.id.in_([o.company_id for o in rows])))).scalars()
    }
    # an order of a company alone is shown with its contact person
    first: dict[uuid.UUID, uuid.UUID] = {}
    q = select(CompanyMembers).where(CompanyMembers.company_id.in_(list(companies)), CompanyMembers.until.is_(None))
    for m in (await db.execute(q.order_by(CompanyMembers.is_main_contact.desc(), CompanyMembers.created_at))).scalars():
        first.setdefault(m.company_id, m.contact_id)
    of = {o.id: o.contact_id or first.get(o.company_id) for o in rows}
    contacts = {c.id: c for c in (await db.execute(select(Contacts).where(Contacts.id.in_(list(of.values()))))).scalars()}
    numbers = dict(
        (await db.execute(select(Orders.id, Orders.number).where(Orders.id.in_([o.order_id for o in rows if o.order_id])))).tuples().all()
    )
    out = []
    for o in rows:
        contact, company = contacts.get(of[o.id]), companies.get(o.company_id)
        out.append(BafOrderView(
            id=o.id, number=o.number, date=date_text(o), contact_id=contact and contact.id, company_id=company and company.id,
            contact_name=contact and contact.name, company_name=company and company.name, total=o.total, paid=o.paid, state=o.state,
            payment=o.payment, method=o.method, manager=o.manager, deadline=o.deadline, open=o.open, lines=o.lines,
            order_id=o.order_id if o.order_id in numbers else None, order_number=numbers.get(o.order_id),
        ))
    return out


async def listed(db: AsyncSession, only_open: bool) -> list[BafOrderView]:
    q = select(BafOrders).order_by(BafOrders.at.desc()).limit(OPEN_LIMIT)
    if only_open:
        q = q.where(BafOrders.open, BafOrders.order_id.is_(None))
    return await views(db, list((await db.execute(q)).scalars()))


async def of_client(db: AsyncSession, kind: str, client_id: uuid.UUID) -> list[BafOrders]:
    column = BafOrders.contact_id if kind == "contacts" else BafOrders.company_id
    q = select(BafOrders).where(column == client_id).order_by(BafOrders.at.desc()).limit(OPEN_LIMIT)
    return list((await db.execute(q)).scalars())


async def find(db: AsyncSession, id_: uuid.UUID) -> BafOrders:
    o = await db.get(BafOrders, id_)
    if not o:
        raise missing("Замовлення BAF не знайдено")
    return o


# ---------------------------------------------------------------- a new order from an old one

async def convertible(db: AsyncSession, id_: uuid.UUID) -> BafOrders:
    """Locked till the commit: one old order makes one new order."""
    q = select(BafOrders).where(BafOrders.id == id_).with_for_update().execution_options(populate_existing=True)
    old = (await db.execute(q)).scalar_one_or_none()
    if not old:
        raise missing("Замовлення BAF не знайдено")
    if old.order_id:
        made = await db.get(Orders, old.order_id)
        if made:
            raise conflict(f"Замовлення BAF {old.number} вже перетворено: {made.number}")
    return old


def take(o: Orders, old: BafOrders, discount: Decimal) -> None:
    """Before the new order is written. Paid for a finished work stays there: a repeat is paid again."""
    o.baf = {"id": str(old.id), "number": old.number, "method": old.method, "discount": float(discount)}
    o.baf_paid = cents(old.paid) if old.open else Decimal(0)


async def converted(db: AsyncSession, user: Users, o: Orders, old: BafOrders) -> None:
    """After the new order is written."""
    old.order_id = o.id
    log(db, o, user, "origin", f"Створено із замовлення BAF {old.number}")
    if o.baf["discount"]:
        log(db, o, user, "payment", f"Знижка {money_text(cents(o.baf['discount']))} · Ціна з BAF")
    if o.baf_paid > 0:
        log(db, o, user, "payment", f"Зараховано оплату з BAF · {money_text(o.baf_paid)} · без чека")
        await db.flush()
        if o.status != "calculation":
            await follow_money(db, user, o)
        elif o.baf_paid >= o.total:
            # a quote waits for the client, paid or not
            o.payment_status = "paid"


async def related(db: AsyncSession, o: Orders) -> list[RelatedDoc]:
    old: Optional[BafOrders] = await db.get(BafOrders, uuid.UUID(o.baf["id"]))
    if not old:
        return []
    url = f"/orders/{o.number}"
    back = [
        RelatedDoc(
            id=str(r.id), type="refund", number=r.number, datetime=aware(r.at), amount=-r.amount, state="Проведено",
            source=METHOD[baf_method(o)], url=url, note=r.posting.get("reason"),
        )
        for r in (await baf_refunds(db, [o.id])).get(o.id, [])
    ]
    return [RelatedDoc(
        id=str(old.id), type="baf", number=old.number, datetime=aware(old.at), amount=old.total, state=old.state or "—",
        source="BAF", url=f"/orders/baf/{old.id}", children=back,
    )]
