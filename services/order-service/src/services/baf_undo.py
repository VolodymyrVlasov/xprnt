"""Cancelling of an import: what it has made goes away, what it has changed is as before.

All or nothing, only the last import and only while nobody works with its records.
"""
import uuid
from collections import defaultdict
from typing import Any

from sqlalchemy import String, cast, delete, inspect, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import Base
from src.models.baf import BafImportRows, BafImports, BafOrders
from src.models.client import ClientCompanies, ClientEvents, ContactPoints, Contacts
from src.models.constructor import ConstructorProducts
from src.models.nomenclature import NomGroups, NomItems, NomPrices
from src.models.order import OrderItems
from src.models.stock import StockBalances, StockDocs, StockLines, StockRolls
from src.models.user import Users
from src.services import clients, nomenclature as nom, people, stock
from src.services.access import full_name, utcnow
from src.services.baf_import import SOURCE, lock
from src.services.baf_records import MODEL, chunks, clear_shelf, dump, key_of, put_shelf, restore, shelves
from src.services.office import current_fx
from src.services.staff import conflict, missing

# what belongs to a record and goes with it
OWN = {ContactPoints.__tablename__, NomPrices.__tablename__, StockBalances.__tablename__, StockRolls.__tablename__}
KIND_OF_TABLE = {model.__tablename__: kind for kind, model in MODEL.items()}
# who uses a record, in words
WHERE = {
    "orders": "є в замовленнях", "baf_orders": "є в іншому замовленні з BAF", "chats": "є в чатах", "contracts": "має договір",
    "super_orders": "є у зведеному замовленні", "company_members": "привʼязано до іншого клієнта", "nom_items": "вибрано в номенклатурі",
    "stock_lines": "є рух на складі", "stock_docs": "є в документах складу",
    "employees": "є працівником", "dictionary_rows": "є постачальником",
}
MAX_REASONS = 5


def _title(x: Any) -> str:
    if isinstance(x, BafOrders):
        return f"Замовлення BAF {x.number}"
    return f"«{x.name}»" if hasattr(x, "name") else "Звʼязок клієнтів"


async def _objects(db: AsyncSession, kind: str, refs: list[str]) -> dict[str, Any]:
    if kind == "member" or kind == "link":
        found = [(ref, await db.get(MODEL[kind], key_of(kind, ref), populate_existing=True)) for ref in refs]
        return {ref: x for ref, x in found if x}
    model = MODEL[kind]
    column = getattr(model, inspect(model).primary_key[0].key)
    out = {}
    for ids in chunks(key_of(kind, ref)[0] for ref in refs):
        rows = await db.execute(select(model).where(column.in_(ids)).with_for_update().execution_options(populate_existing=True))
        out |= {str(x.id): x for x in rows.scalars()}
    return out


async def _used(db: AsyncSession, kind: str, made: dict[str, Any], touched: dict[str, set[str]]) -> dict[str, str]:
    """Ref → where it is used by something that the import has not made. The tables are found by their foreign keys,
    so a section added later is seen too."""
    out: dict[str, str] = {}
    ids = [x.id for x in made.values()]
    table = MODEL[kind].__table__
    for other in Base.metadata.tables.values():
        if other.name in OWN:
            continue
        for column in other.columns:
            if not any(f.column.table is table for f in column.foreign_keys) or column.name == "duplicateOfId":
                continue
            mine = touched.get(KIND_OF_TABLE.get(other.name, ""), set())
            for part in chunks(ids):
                q = select(column, *other.primary_key.columns).where(column.in_(part))
                for ref, *key in (await db.execute(q)).all():
                    if "|".join(str(k) for k in key) not in mine:
                        out.setdefault(str(ref), WHERE.get(other.name, "уже використовується"))
    return out


def _then(now: dict, after: dict) -> dict:
    """A column added after that import is not a change."""
    return {k: v for k, v in now.items() if k in after}


async def _items_in_json(db: AsyncSession, ids: set[int]) -> dict[str, str]:
    """Positions named inside orders, products and coatings of groups: there are no foreign keys."""
    out: dict[str, str] = {}

    def walk(v: Any, where: str) -> None:
        if isinstance(v, dict):
            for k, x in v.items():
                if k == "itemId" and isinstance(x, (int, str)) and str(x).isdigit() and int(x) in ids:
                    out.setdefault(str(x), where)
                elif k == "variants" and isinstance(x, list):
                    for y in x:
                        if isinstance(y, int) and y in ids:
                            out.setdefault(str(y), where)
                walk(x, where)
        elif isinstance(v, list):
            for x in v:
                walk(x, where)

    if not ids:
        return out
    named = lambda c: cast(c, String).contains("itemId")  # noqa: E731
    q = select(OrderItems.consumption, OrderItems.materials, OrderItems.config)
    for row in (await db.execute(q.where(or_(named(OrderItems.consumption), named(OrderItems.materials), named(OrderItems.config))))).all():
        walk(list(row), "є в замовленнях")
    for p in (await db.execute(select(ConstructorProducts.params, ConstructorProducts.calculation, ConstructorProducts.tech))).all():
        walk(list(p), "вибрано у виробі конструктора")
    for d in (await db.execute(select(StockDocs.data).where(named(StockDocs.data)))).scalars():
        walk(d, WHERE["stock_docs"])
    for f in (await db.execute(select(NomGroups.finishing))).scalars():
        walk(f, "вибрано в покриттях групи")
    for i, f in (await db.execute(select(NomItems.id, NomItems.finishing).where(NomItems.id.not_in(ids)))).all():
        walk(f, "вибрано в покриттях позиції")
    return out


async def undo(db: AsyncSession, user: Users, import_id: uuid.UUID) -> BafImports:
    await lock(db)
    await stock.lock(db)
    job = await db.get(BafImports, import_id)
    if not job:
        raise missing("Імпорт не знайдено")
    if job.undone_at:
        raise conflict("Імпорт уже скасовано")
    last = select(BafImports.id).where(BafImports.undone_at.is_(None)).order_by(BafImports.at.desc()).limit(1)
    if (await db.execute(last)).scalar_one() != job.id:
        raise conflict("Спершу скасуйте пізніший імпорт")

    rows: dict[str, dict[str, BafImportRows]] = defaultdict(dict)
    for r in (await db.execute(select(BafImportRows).where(BafImportRows.import_id == job.id))).scalars():
        rows[r.kind][r.ref] = r
    objects = {kind: await _objects(db, kind, list(rows[kind])) for kind in MODEL if rows[kind]}
    items = objects.get("item", {})
    lie = await shelves(db, [i.id for i in items.values()])

    reasons: dict[str, str] = {}
    for kind, found in objects.items():
        # what BAF gave is not a change of a person; a joined client has moved its codes
        if kind == "link":
            continue
        for ref, r in rows[kind].items():
            x = found.get(ref)
            if not x:
                reasons.setdefault("Запис", "уже видалено")
            elif _then(dump(kind, x, lie.get(x.id) if kind == "item" else None), r.after) != r.after:
                reasons.setdefault(_title(x), "перетворено на нове замовлення" if kind == "order" and x.order_id else "змінено після імпорту")
    touched = {kind: set(found) for kind, found in rows.items()}
    made = {kind: {ref: x for ref, x in found.items() if rows[kind][ref].before is None} for kind, found in objects.items()}
    for kind in ("contact", "company", "item", "supplier"):
        used = await _used(db, kind, made.get(kind, {}), touched) if made.get(kind) else {}
        if kind == "item":
            used |= await _items_in_json(db, {x.id for x in made.get(kind, {}).values()})
        for ref, why in used.items():
            reasons.setdefault(_title(made[kind][ref]), why)
    # a balance may be the same after documents that have taken and returned
    moved = [ref for ref, r in rows["item"].items() if r.before and r.before["shelf"] != r.after["shelf"]]
    for part in chunks(int(ref) for ref in moved):
        for i in (await db.execute(select(StockLines.item_id).where(StockLines.item_id.in_(part)).distinct())).scalars():
            reasons.setdefault(_title(items[str(i)]), WHERE["stock_lines"])
    if reasons:
        first = "; ".join(f"{title}: {why}" for title, why in list(reasons.items())[:MAX_REASONS])
        more = f"; ще {len(reasons) - MAX_REASONS}" if len(reasons) > MAX_REASONS else ""
        raise conflict(f"Імпорт не можна скасувати, його записи вже в роботі. {first}{more}")

    # first back what was changed: it may point to what is going to be deleted
    repriced = []
    for kind, found in objects.items():
        for ref, x in found.items():
            if (before := rows[kind][ref].before) is None:
                continue
            restore(kind, x, before)
            if kind in ("contact", "company"):
                clients.index(x)
                clients.log(db, user, x.id, f"Скасовано: {SOURCE}")
            if kind == "item":
                repriced.append(x)
                if before["shelf"] != rows[kind][ref].after["shelf"]:
                    await put_shelf(db, x.id, before["shelf"])
    await db.flush()
    if repriced:
        await nom.reprice(db, await current_fx(db), repriced)
    for kind in MODEL:
        gone = list(made.get(kind, {}).values())
        if not gone:
            continue
        for model in (Contacts, ClientCompanies):
            if MODEL[kind] is model:
                for ids in chunks(x.id for x in gone):
                    q = select(model).where(model.duplicate_of_id.in_(ids))
                    for x in (await db.execute(q)).scalars():
                        x.duplicate_of_id = None
                    await db.execute(delete(ClientEvents).where(ClientEvents.client_id.in_(ids)))
                await db.flush()
        if kind == "item":
            for x in gone:
                await clear_shelf(db, x.id)
            for ids in chunks(x.id for x in gone):
                await db.execute(delete(NomPrices).where(NomPrices.item_id.in_(ids)).execution_options(synchronize_session="fetch"))
        # imported before the suppliers had cards: the program has made the card itself
        cards = [("contacts", x.contact_id) if x.contact_id else ("companies", x.company_id) for x in gone] if kind == "supplier" else []
        for x in gone:
            await db.delete(x)
        await db.flush()
        for of, id_ in cards:
            if id_ and str(id_) not in made.get("company", {}):
                await people.forget_supplier(db, of, id_)
    job.undone_at, job.undone_by = utcnow(), full_name(user)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise conflict("Дані щойно змінились. Спробуйте ще раз")
    return job
