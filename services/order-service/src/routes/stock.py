"""«Склад» (docs/admin-design/specs/44-stock.md). Who has the section works with it, the sums only with «Фінансові дані»."""
import uuid
from datetime import date
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.stock import StockDocs
from src.models.user import Users
from src.schemas.stock import CountStart, FactInput, ReceiptSave, TransferAccept, TransferSave, WriteoffBody
from src.services import stock, stock_docs as docs, stock_scan
from src.services.access import STAFF_ROLES
from src.services.order_base import find_order
from src.services.rights import has_right, require_right
from src.services.staff import bad, my_branches, scope_of
from src.services.stock_model import rounded
from src.utils.sorting import page_of

router = APIRouter(prefix="/stock", tags=["stock"])
can_use = require_right("stock")
Db = Depends(get_db)
User = Depends(can_use)


async def _money(db: AsyncSession, user: Users) -> bool:
    return await has_right(db, user, "fin:finance")


async def _mine(db: AsyncSession, user: Users) -> list[uuid.UUID]:
    return [b.id for b in (await my_branches(db, user))[0]]


async def _scope(db: AsyncSession, user: Users, request: Request) -> list[uuid.UUID]:
    return [uuid.UUID(x) for x in await scope_of(db, user, request)]


async def _branch(db: AsyncSession, user: Users, request: Request, asked: Optional[uuid.UUID]) -> uuid.UUID:
    """The branch of a new document: chosen in the form, in the header, or the only one."""
    ids = await _mine(db, user) if asked else await _scope(db, user, request)
    if asked and asked in ids:
        return asked
    if asked or len(ids) != 1:
        raise bad("Виберіть філію")
    return ids[0]


async def _saved(db: AsyncSession, d: StockDocs) -> dict[str, str]:
    await db.commit()
    return {"id": str(d.id), "number": d.number}


def _many(value: Optional[str]) -> Optional[list[str]]:
    return None if value is None else value.split(",")


# ---------------------------------------------------------------- «Залишки»

SORT = ("onHand", "reserved", "available", "value", "lastAt")


@router.get("/balances")
async def balances(
    request: Request, q: str = "", groups: Optional[str] = None, suppliers: Optional[str] = None, carriers: Optional[str] = None,
    inStock: bool = False, reserved: bool = False, sort: str = "", dir: str = "desc", cursor: str = Query("0", max_length=9),
    limit: int = Query(50, ge=1, le=10_000), db: AsyncSession = Db, user: Users = User,
) -> dict[str, Any]:
    money = await _money(db, user)
    text = q.strip().lower()
    asked = [(key, _many(v)) for key, v in (("groupId", groups), ("supplierId", suppliers), ("carrier", carriers))]
    rows = [
        b for b in await stock.balances(db, await stock.shelves(db), await _scope(db, user, request), money)
        if (not text or text in b["name"].lower() or text in b["article"].lower())
        and all(v is None or (b[key] or "none") in v for key, v in asked)
        and (not inStock or b["onHand"] != 0) and (not reserved or b["reserved"] > 0)
    ]
    if sort in SORT:
        # nothing has moved yet, or the cost is hidden: the lowest
        rows.sort(key=lambda b: (b[sort] is not None, b[sort]) if b[sort] is not None else (False,), reverse=dir != "asc")
    page, after = page_of(rows, cursor, limit)
    return {"total": len(rows), "items": page, "next_cursor": after, "value": rounded(sum(b["value"] for b in rows)) if money else None}


@router.get("/groups")
async def groups(request: Request, db: AsyncSession = Db, user: Users = User) -> list[dict[str, Any]]:
    """Groups that lie on the stock, for the filters and a new count: each roll is a row of its own."""
    s, branches, out = await stock.shelves(db), await _scope(db, user, request), {}
    for p in s.places.values():
        g = out.setdefault(p.group.id, {"id": str(p.group.id), "name": p.group_name, "count": 0, "countRows": 0})
        g["count"] += 1
        g["countRows"] += 1 if p.width is None else sum(r.branch_id in branches for r in s.rolls_at(p))
    return list(out.values())


# ---------------------------------------------------------------- «Документи»

@router.get("/documents")
async def documents(
    request: Request, q: str = "", from_: Optional[date] = Query(None, alias="from"), to: Optional[date] = None,
    types: Optional[str] = None, states: Optional[str] = None, cursor: str = Query("0", max_length=9),
    limit: int = Query(50, ge=1, le=500), db: AsyncSession = Db, user: Users = User,
) -> dict[str, Any]:
    start = int(cursor) if cursor.isdecimal() else 0
    scope, money = await _scope(db, user, request), await _money(db, user)
    return await docs.documents(db, scope, money, q.strip(), _many(types), _many(states), from_, to, start, limit)


@router.get("/documents/{id_}")
async def document(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, Any]:
    return await docs.document_view(db, id_, await _mine(db, user), await _money(db, user))


@router.post("/documents/{id_}/cancel")
async def cancel_document(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.cancel_document(db, user, id_, await _mine(db, user)))


@router.delete("/documents/{id_}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_draft(id_: str, db: AsyncSession = Db, user: Users = User) -> None:
    await docs.delete_draft(db, id_, await _mine(db, user))
    await db.commit()


# ---------------------------------------------------------------- «Надходження»

@router.get("/receipts/duplicate")
async def duplicate(
    supplierId: str = "", invoiceNo: str = "", except_: str = Query("", alias="except"), db: AsyncSession = Db, _: Users = User
) -> dict[str, Optional[str]]:
    return {"number": await docs.duplicate_of(db, supplierId, invoiceNo, except_)}


@router.post("/receipts/scan")
async def scan(
    request: Request, files: list[UploadFile] = File([]), branchId: Optional[uuid.UUID] = Form(None), db: AsyncSession = Db,
    user: Users = User,
) -> dict[str, str]:
    """The pages of one document → a draft."""
    return await _saved(db, await stock_scan.scan(db, user, files, await _branch(db, user, request, branchId)))


@router.post("/receipts/{id_}/merge")
async def merge(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.merge_receipt(db, id_, await _mine(db, user)))


@router.get("/receipts/{id_}")
async def receipt(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, Any]:
    return await docs.receipt_view(db, id_, await _mine(db, user), await _money(db, user))


@router.post("/receipts")
@router.put("/receipts/{id_}")
async def save_receipt(
    request: Request, body: ReceiptSave, id_: Optional[str] = None, db: AsyncSession = Db, user: Users = User
) -> dict[str, str]:
    branch = await _branch(db, user, request, body.branch_id)
    return await _saved(db, await docs.save_receipt(db, user, id_, body, branch, await _mine(db, user), await _money(db, user)))


# ---------------------------------------------------------------- «Списання», «Переоблік»

@router.post("/writeoffs")
async def write_off(request: Request, body: WriteoffBody, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.write_off(db, user, body, await _branch(db, user, request, body.branch_id)))


@router.get("/counts/open")
async def open_counts(request: Request, db: AsyncSession = Db, user: Users = User) -> dict[str, int]:
    return {"count": await docs.open_counts(db, await _scope(db, user, request))}


@router.post("/counts")
async def start_count(request: Request, body: CountStart, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.start_count(db, user, body, await _branch(db, user, request, body.branch_id)))


@router.get("/counts/{id_}")
async def count(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, Any]:
    return await docs.count_view(db, id_, await _mine(db, user), await _money(db, user))


@router.put("/counts/{id_}/lines/{line}")
async def set_fact(id_: str, line: str, body: FactInput, db: AsyncSession = Db, user: Users = User) -> dict[str, Any]:
    mine = await _mine(db, user)
    await docs.set_fact(db, user, id_, line, body, mine)
    await db.commit()
    return await docs.count_view(db, id_, mine, await _money(db, user))


@router.post("/counts/{id_}/post")
async def post_count(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.post_count(db, user, id_, await _mine(db, user)))


@router.post("/counts/{id_}/cancel")
async def drop_count(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.drop_count(db, user, id_, await _mine(db, user)))


# ---------------------------------------------------------------- «Переміщення»

@router.get("/transfers/{id_}")
async def transfer(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, Any]:
    return await docs.transfer_view(db, id_, await _mine(db, user), await _money(db, user))


@router.post("/transfers")
@router.put("/transfers/{id_}")
async def save_transfer(body: TransferSave, id_: Optional[str] = None, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.save_transfer(db, user, id_, body, await _mine(db, user)))


@router.post("/transfers/{id_}/accept")
async def accept_transfer(id_: str, body: TransferAccept, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.accept_transfer(db, user, id_, body.received, await _mine(db, user)))


@router.post("/transfers/{id_}/cancel")
async def cancel_transfer(id_: str, db: AsyncSession = Db, user: Users = User) -> dict[str, str]:
    return await _saved(db, await docs.cancel_transfer(db, user, id_, await _mine(db, user)))


# ---------------------------------------------------------------- an order on the press is canceled

@router.get("/orders/{ref}/materials")
async def materials(ref: str, db: AsyncSession = Db, _: Users = Depends(require_role(*STAFF_ROLES))) -> list[dict[str, Any]]:
    return await stock.materials_to_ask(db, await find_order(db, ref))
