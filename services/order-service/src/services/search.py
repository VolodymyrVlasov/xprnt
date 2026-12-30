"""Global search of the panel (admin-v2 features/search): clients, orders with those of BAF, ТТН, products.

The same rules as admin-v2 mocks/searchStore.ts: everyone finds what the role may open, old orders only those who may
make a new one from them.
"""
import re
import uuid
from datetime import datetime
from typing import Any, Iterable, Optional

from sqlalchemy import ColumnElement, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.baf import BafOrders
from src.models.client import ClientCompanies, CompanyMembers, ContactPoints, Contacts
from src.models.constructor import ConstructorProducts
from src.models.order import Orders
from src.models.shipment import Shipments
from src.models.user import Users
from src.services import clients
from src.services.access import aware, role_of
from src.services.cash import like
from src.services.order_base import in_branches, sees_prices, visible_ids
from src.services.rights import has_right
from src.services.staff import KYIV

MIN_CHARS = 4
# more than a person will look through; the total is counted of them
MAX_FOUND = 500


def _phone(text: str) -> Optional[str]:
    """Digits of a query that looks like a phone, without the country code."""
    if not re.fullmatch(r"[\d\s()+-]{4,}", text):
        return None
    return re.sub(r"^38(?=0)", "", re.sub(r"\D", "", text))


def _by_client(contact: Any, company: Any, text: str) -> list[ColumnElement[bool]]:
    """Orders whose client is found by the name, phone or code."""
    return [
        contact.in_(select(Contacts.id).where(clients.matches("contacts", text))),
        company.in_(select(ClientCompanies.id).where(clients.matches("companies", text))),
    ]


async def _first_phones(db: AsyncSession, contact_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, str]:
    out: dict[uuid.UUID, str] = {}
    q = select(ContactPoints).where(ContactPoints.contact_id.in_(list(contact_ids))).order_by(ContactPoints.position)
    for p in (await db.execute(q)).scalars():
        if p.kind == "phone":
            out.setdefault(p.contact_id, p.value)
    return out


async def _clients(db: AsyncSession, text: str, prices: bool, old: bool) -> list[dict[str, Any]]:
    found: list[tuple[str, Any]] = []
    for kind in ("companies", "contacts"):
        model = clients.MODEL[kind]
        q = select(model).where(clients.matches(kind, text)).order_by(model.created_at.desc(), model.id).limit(MAX_FOUND)
        found += [(kind, c) for c in (await db.execute(q)).scalars()]
    if not found:
        return []
    ids = [c.id for _, c in found]
    main: dict[uuid.UUID, uuid.UUID] = {}
    q = select(CompanyMembers).where(CompanyMembers.company_id.in_(ids), CompanyMembers.until.is_(None))
    for m in (await db.execute(q.order_by(CompanyMembers.is_main.desc(), CompanyMembers.created_at))).scalars():
        main.setdefault(m.company_id, m.contact_id)
    persons = {c.id: c for c in (await db.execute(select(Contacts).where(Contacts.id.in_(list(main.values()))))).scalars()}
    phones = await _first_phones(db, [*ids, *main.values()])
    totals = {kind: await clients.totals(db, kind, [c.id for k, c in found if k == kind]) for kind in ("companies", "contacts")}
    earlier: dict[uuid.UUID, list[BafOrders]] = {}
    if old:
        q = select(BafOrders).where(BafOrders.order_id.is_(None), or_(BafOrders.contact_id.in_(ids), BafOrders.company_id.in_(ids)))
        for o in (await db.execute(q)).scalars():
            for i in (o.contact_id, o.company_id):
                if i:
                    earlier.setdefault(i, []).append(o)
    out = []
    for kind, c in found:
        t = totals[kind][c.id]
        mine = earlier.get(c.id, [])
        dates = [aware(d) for d in (t.get("last_order_at"), *(o.at for o in mine)) if d]
        if kind == "companies":
            person = main.get(c.id)
            sub = " · ".join(x for x in (person and persons[person].name, phones.get(person), c.code) if x)
        else:
            sub = phones.get(c.id) or (c.points[0].value if c.points else "")
        out.append({
            "id": c.id, "kind": kind, "name": c.name, "sub": sub, "orders": t["orders_count"] + len(mine),
            "lastOrderAt": max(dates) if dates else None,
            "sum": float(t["orders_sum"] + sum(o.total for o in mine)) if prices else None,
        })
    return out


def summary_of_old(lines: list[dict[str, Any]]) -> str:
    if not lines:
        return ""
    first = lines[0]
    more = f" · ще {len(lines) - 1}" if len(lines) > 1 else ""
    qty = f"{first.get('qty') or 0:,.3f}".rstrip("0").rstrip(".").replace(",", "\u00a0").replace(".", ",")
    return f"{first.get('name', '')} · {qty} {first.get('unit', '')}{more}"


async def _orders(db: AsyncSession, text: str, mine: set[uuid.UUID], prices: bool) -> list[dict[str, Any]]:
    by = [like(x, text) for x in (Orders.number, Orders.payer_name, Orders.contact_name)]
    by += _by_client(Orders.contact_id, Orders.payer_id, text)
    by.append(Orders.id.in_(select(Shipments.order_id).where(like(Shipments.ttn, text.replace(" ", "")))))
    q = select(Orders).where(in_branches(mine), or_(*by)).order_by(Orders.created_at.desc()).limit(MAX_FOUND)
    return [
        {
            "id": o.id, "number": o.number, "date": aware(o.created_at), "client": o.payer_name or o.contact_name, "summary": o.summary,
            "total": float(o.total) if prices else None, "status": o.status, "payment": o.payment_status, "state": "",
            "deadline": o.finish_at and aware(o.finish_at),
        }
        for o in (await db.execute(q)).scalars()
    ]


def _deadline(value: Optional[str]) -> Optional[datetime]:
    try:
        at = datetime.fromisoformat(value) if value else None
    except ValueError:
        return None
    return at and (at if at.tzinfo else at.replace(tzinfo=KYIV))


async def _old_orders(db: AsyncSession, text: str) -> list[dict[str, Any]]:
    """Those already turned into ours are found as ours."""
    by = [like(BafOrders.number, text), *_by_client(BafOrders.contact_id, BafOrders.company_id, text)]
    q = select(BafOrders).where(BafOrders.order_id.is_(None), or_(*by)).order_by(BafOrders.at.desc()).limit(MAX_FOUND)
    rows = list((await db.execute(q)).scalars())
    names: dict[uuid.UUID, str] = {}
    for model, column in ((ClientCompanies, "company_id"), (Contacts, "contact_id")):
        ids = [i for o in rows if (i := getattr(o, column))]
        names.update((await db.execute(select(model.id, model.name).where(model.id.in_(ids)))).tuples().all())
    return [
        {
            "id": o.id, "number": o.number, "date": aware(o.at), "client": names.get(o.company_id) or names.get(o.contact_id) or "—",
            "summary": summary_of_old(o.lines), "total": float(o.total), "status": None, "payment": None, "state": o.state,
            "deadline": _deadline(o.deadline),
        }
        for o in rows
    ]


async def _shipments(db: AsyncSession, text: str, mine: set[uuid.UUID]) -> list[dict[str, Any]]:
    by = [like(Shipments.ttn, text.replace(" ", "")), like(Orders.number, text), like(Orders.payer_name, text), like(Orders.contact_name, text)]
    by += _by_client(Orders.contact_id, Orders.payer_id, text)
    if digits := _phone(text):
        by.append(Orders.contact_id.in_(select(ContactPoints.contact_id).where(ContactPoints.kind == "phone", like(ContactPoints.value, digits))))
    q = select(Shipments, Orders).join(Orders, Orders.id == Shipments.order_id).where(in_branches(mine), or_(*by))
    out = []
    for s, o in (await db.execute(q.order_by(Shipments.created_at.desc()).limit(MAX_FOUND))).all():
        d = s.data
        street = ", ".join(x for x in (d.get("street"), d.get("house")) if x)
        out.append({
            "ttn": s.ttn, "order": o.number, "recipient": d.get("recipient") or o.contact_name,
            "place": ", ".join(x for x in (d.get("city"), d.get("point") or street) if x), "state": s.state,
        })
    return out


async def search(db: AsyncSession, user: Users, q: str, limit: int) -> dict[str, Any]:
    text = q.strip()
    empty: dict[str, Any] = {k: {"total": 0, "items": []} for k in ("clients", "orders", "shipments", "products")}
    if len(text) < MIN_CHARS or not clients.fold(text):
        return empty
    prices = await sees_prices(db, user)
    old = prices and role_of(user) in ("admin", "manager")
    mine = await visible_ids(db, user)
    found: dict[str, list[dict[str, Any]]] = {"clients": [], "orders": [], "shipments": [], "products": []}
    if await has_right(db, user, "clients"):
        found["clients"] = await _clients(db, text, prices, old)
    if await has_right(db, user, "orders"):
        orders = await _orders(db, text, mine, prices)
        if old:
            orders = sorted([*orders, *await _old_orders(db, text)], key=lambda x: x["date"], reverse=True)
        found["orders"] = orders
        found["shipments"] = await _shipments(db, text, mine)
    if await has_right(db, user, "products"):
        by = ConstructorProducts.name_key.contains(text.lower(), autoescape=True)
        q_ = select(ConstructorProducts.id, ConstructorProducts.name).where(ConstructorProducts.status == "enabled", by)
        found["products"] = [{"id": i, "name": n} for i, n in (await db.execute(q_.order_by(ConstructorProducts.name))).all()]
    return {k: {"total": len(v), "items": v[:limit]} for k, v in found.items()}
