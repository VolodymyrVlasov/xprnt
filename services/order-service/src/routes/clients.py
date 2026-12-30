"""«Клієнти»: contacts and companies in one journal, their cards, links, duplicates and history."""
import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db
from src.models.user import Users
from src.schemas.clients import (
    Balance,
    ClientIds,
    ClientInput,
    ClientOrder,
    ClientSearch,
    CompanyInput,
    CompanyPage,
    CompanyView,
    ContactInput,
    ContactPage,
    ContactView,
    Count,
    Duplicate,
    Event,
    Kind,
    Linked,
    Member,
    MemberInput,
    MergeInput,
    Tab,
)
from src.services import baf, clients, search
from src.services.access import aware
from src.services.rights import require_right
from src.services.staff import bad

router = APIRouter(tags=["clients"])
allowed = require_right("clients")


async def _page(db: AsyncSession, user: Users, kind: str, tab: str, q: str, balance, companies, cursor: int, limit: int) -> dict[str, Any]:
    of_tab, where = await clients.filtered(db, user, tab, q, balance, companies)
    if of_tab != kind:
        raise bad("Вкладка іншого списку")
    total = await clients.count(db, kind, where)
    found = await clients.portion(db, kind, where, cursor, limit)
    after = cursor + limit
    return {"total": total, "items": await clients.rows(db, kind, found), "next_cursor": str(after) if after < total else None}


@router.get("/contacts", response_model=ContactPage)
async def list_contacts(
    tab: str = "contacts",
    q: str = Query("", max_length=200),
    balance: Optional[Balance] = None,
    companies: Optional[Linked] = None,
    cursor: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    user: Users = Depends(allowed),
):
    return await _page(db, user, "contacts", tab, q, balance, companies, cursor, limit)


@router.get("/companies", response_model=CompanyPage)
async def list_companies(
    tab: str = "companies",
    q: str = Query("", max_length=200),
    balance: Optional[Balance] = None,
    cursor: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    user: Users = Depends(allowed),
):
    return await _page(db, user, "companies", tab, q, balance, None, cursor, limit)


@router.get("/clients/count", response_model=Count)
async def count_clients(
    tab: str = "contacts",
    q: str = Query("", max_length=200),
    balance: Optional[Balance] = None,
    companies: Optional[Linked] = None,
    db: AsyncSession = Depends(get_db),
    user: Users = Depends(allowed),
):
    kind, where = await clients.filtered(db, user, tab, q, balance, companies)
    return Count(count=await clients.count(db, kind, where))


@router.get("/clients/search", response_model=ClientSearch)
async def search_clients(
    q: str = Query("", max_length=200), db: AsyncSession = Depends(get_db), _: Users = Depends(allowed)
):
    """Up to 6 contacts and 6 companies; without a query — the newest."""
    return await clients.search(db, q)


@router.post("/clients", response_model=ClientIds, status_code=status.HTTP_201_CREATED)
async def create_client(body: ClientInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    if not body.contact and not body.company:
        raise bad("Вкажіть контакт або компанію")
    if body.company and not body.contact and not body.link_contact_id:
        raise bad("Додайте контакт компанії")
    contact_id, company_id = body.link_contact_id, body.link_company_id
    if body.contact:
        contact_id = (await clients.create(db, user, "contacts", body.contact)).id
    if body.company:
        company_id = (await clients.create(db, user, "companies", body.company)).id
    if contact_id and company_id:
        await clients.set_member(db, user, MemberInput(contact_id=contact_id, company_id=company_id, role=body.role))
    await db.commit()
    return ClientIds(contact_id=contact_id, company_id=company_id)


@router.get("/contacts/duplicates", response_model=list[Duplicate])
async def duplicates_of_contact(
    name: str = "",
    phone: str = "",
    email: str = "",
    exclude: Optional[uuid.UUID] = None,
    db: AsyncSession = Depends(get_db),
    _: Users = Depends(allowed),
):
    return await clients.duplicates(db, "contacts", name=name, phone=phone, email=email, exclude=exclude)


@router.get("/companies/duplicates", response_model=list[Duplicate])
async def duplicates_of_company(
    name: str = "",
    code: str = "",
    exclude: Optional[uuid.UUID] = None,
    db: AsyncSession = Depends(get_db),
    _: Users = Depends(allowed),
):
    return await clients.duplicates(db, "companies", name=name, code=code, exclude=exclude)


@router.post("/contacts/merge", response_model=ContactView)
async def merge_contacts(body: MergeInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await clients.view(db, "contacts", await clients.merge(db, user, "contacts", body))


@router.post("/companies/merge", response_model=CompanyView)
async def merge_companies(body: MergeInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await clients.view(db, "companies", await clients.merge(db, user, "companies", body))


@router.get("/contacts/{client_id}", response_model=ContactView)
async def get_contact(client_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(allowed)):
    return await clients.view(db, "contacts", await clients.get_client(db, "contacts", client_id))


@router.get("/companies/{client_id}", response_model=CompanyView)
async def get_company(client_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(allowed)):
    return await clients.view(db, "companies", await clients.get_client(db, "companies", client_id))


@router.put("/contacts/{client_id}", response_model=ContactView)
async def save_contact(
    client_id: uuid.UUID, body: ContactInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)
):
    return await clients.view(db, "contacts", await clients.change(db, user, "contacts", client_id, body))


@router.put("/companies/{client_id}", response_model=CompanyView)
async def save_company(
    client_id: uuid.UUID, body: CompanyInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)
):
    return await clients.view(db, "companies", await clients.change(db, user, "companies", client_id, body))


@router.put("/members", response_model=Member)
async def save_member(body: MemberInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    m = await clients.set_member(db, user, body)
    await db.commit()
    return Member(**{k: getattr(m, k) for k in Member.model_fields})


@router.get("/clients/{kind}/{client_id}/history", response_model=list[Event])
async def client_history(
    kind: Kind, client_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(allowed)
):
    return await clients.history(db, kind, client_id)


@router.get("/clients/{kind}/{client_id}/orders", response_model=list[ClientOrder])
async def client_orders(kind: Kind, client_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(allowed)):
    c = await clients.get_client(db, kind, client_id)
    ours = [
        ClientOrder(id=o.id, number=o.number, created_at=aware(o.created_at), status=o.status, total=o.total, summary=o.summary)
        for o in await clients.orders_of(db, kind, c.id)
    ]
    # old orders of BAF stand among ours by date, with the state they had there
    old = [
        ClientOrder(id=o.id, number=o.number, created_at=aware(o.at), status=None, baf_state=o.state, total=o.total, summary=search.summary_of_old(o.lines) or "—")
        for o in await baf.of_client(db, kind, c.id)
    ]
    return sorted([*ours, *old], key=lambda o: o.created_at, reverse=True)


@router.get("/users/me/client-tabs", response_model=list[Tab])
async def client_tabs(db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await clients.tabs_of(db, user.id)


@router.put("/users/me/client-tabs", response_model=list[Tab])
async def save_client_tabs(body: list[Tab], db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    if len(body) > 20:
        raise bad("Не більше 20 вкладок")
    return await clients.save_tabs(db, user, body)
