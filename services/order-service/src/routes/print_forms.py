"""«Друковані форми» of orders and receipts."""
import uuid
from datetime import date
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_current_user, get_db
from src.models.money import Receipts
from src.models.user import Users
from src.schemas.order import IssuedInput
from src.services import cash, order_docs
from src.services.merged import find as find_merged
from src.services.order_base import forbidden, sees_prices
from src.services.rights import require_right
from src.services.staff import conflict, missing

router = APIRouter(prefix="/print-forms", tags=["print forms"])


@router.get("/documents")
async def documents(
    refs: str = "", merged: str = "", db: AsyncSession = Depends(get_db), user: Users = Depends(require_right("orders"))
) -> dict[str, Any]:
    """`refs` — numbers of orders, `merged` — the number of a super-order."""
    if merged:
        if not await sees_prices(db, user):
            raise forbidden("Немає доступу до цін")
        return await order_docs.merged_pack(db, await find_merged(db, merged))
    pack = await order_docs.pack(db, user, [r for r in refs.split(",") if r][:100])
    # without prices there are no sellers either: a worker prints only labels
    for d in pack["docs"] if pack["sellers"] else []:
        d["receipts"] = await cash.printed(db, d["ref"])
    return pack


@router.get("/receipts/{receipt_id}")
async def receipt(receipt_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(get_current_user)) -> dict[str, Any]:
    """The paper copy of one receipt, 58 mm."""
    if not await sees_prices(db, user):
        raise forbidden("Немає доступу до цін")
    r = await db.get(Receipts, receipt_id)
    if not r:
        raise missing("Чек не знайдено")
    if r.state != "done":
        raise conflict("Чек ще не фіскалізовано")
    return {**await order_docs.sellers_and_branch(db, r.branch_id), "receipts": [await cash.view(db, r)]}


@router.get("/reconciliation")
async def reconciliation(
    client_id: uuid.UUID = Query(alias="clientId"), company_id: Optional[uuid.UUID] = Query(None, alias="companyId"), from_: date = Query(alias="from"),
    to: date = Query(), db: AsyncSession = Depends(get_db), user: Users = Depends(require_right("clients")),
) -> dict[str, Any]:
    """«Акт звірки»."""
    if not await sees_prices(db, user):
        raise forbidden("Немає доступу до цін")
    return await order_docs.reconciliation(db, client_id, company_id, from_, to)


@router.post("/issued", status_code=status.HTTP_204_NO_CONTENT)
async def issued(body: list[IssuedInput], db: AsyncSession = Depends(get_db), user: Users = Depends(require_right("orders"))):
    await order_docs.issue(db, user, body)
