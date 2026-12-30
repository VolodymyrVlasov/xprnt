"""«Зведені замовлення»; the answers are of admin-v2 features/merged/types.ts."""
import uuid
from datetime import date
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db
from src.models.merged import SuperOrders
from src.models.user import Users
from src.schemas.bank import ReasonInput
from src.schemas.merged import InvoiceInput, MergedInput, MergedPatch, MergedPaymentInput, OrderIds
from src.services import merged
from src.services.access import role_of
from src.services.order_base import OFFICE, forbidden, sees_prices
from src.services.rights import require_right
from src.services.staff import bad

router = APIRouter(prefix="/super-orders", tags=["super-orders"])


async def office(user: Users = Depends(require_right("super_orders")), db: AsyncSession = Depends(get_db)) -> Users:
    if role_of(user) not in OFFICE or not await sees_prices(db, user):
        raise forbidden("Немає доступу до зведених замовлень")
    return user


async def _query(
    q: str = Query("", max_length=200), tab: str = "all", states: Optional[str] = None, manager: Optional[str] = None, rule: Optional[str] = None,
    overdue: bool = False, from_: Optional[date] = Query(None, alias="from"), to: Optional[date] = None,
) -> dict[str, Any]:
    return {
        "q": q, "tab": tab, "states": set(states.split(",")) if states else None, "manager": manager, "rule": rule, "overdue": overdue,
        "from": from_, "to": to,
    }


@router.get("")
async def list_merged(
    query: dict = Depends(_query), sort: str = "created_desc", cursor: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db), _: Users = Depends(office),
):
    rows = merged.ordered(await merged.journal(db, query), sort)
    after = cursor + limit
    return {"items": rows[cursor:after], "total": len(rows), "next_cursor": str(after) if after < len(rows) else None}


@router.get("/count")
async def count(query: dict = Depends(_query), db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return {"count": len(await merged.journal(db, query))}


@router.get("/facets")
async def facets(query: dict = Depends(_query), db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    rows = await merged.journal(db, query, skip_state=True)
    managers = (await db.execute(select(SuperOrders.manager_name).distinct())).scalars()
    return {"states": {s: sum(r["state"] == s for r in rows) for s in merged.STATES}, "managers": sorted(managers)}


@router.get("/payers")
async def payers(q: str = Query("", max_length=200), ids: Optional[str] = None, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    """For the dialogs: a search, or exact ids."""
    try:
        known = [uuid.UUID(i) for i in ids.split(",")] if ids else None
    except ValueError:
        raise bad("Виберіть платника")
    return await merged.payers(db, q, known)


@router.get("/candidates")
async def candidates(payer: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await merged.candidates(db, payer)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create(body: MergedInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.create(db, user, body))


@router.get("/{number}")
async def one(number: str, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await merged.view(db, await merged.find(db, number))


@router.get("/{number}/history")
async def history(number: str, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await merged.history(db, number)


@router.patch("/{number}")
async def patch(number: str, body: MergedPatch, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.patch(db, user, number, body))


@router.delete("/{number}", status_code=status.HTTP_204_NO_CONTENT)
async def disband(number: str, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    await merged.disband(db, user, number)


@router.post("/{number}/orders")
async def add_orders(number: str, body: OrderIds, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.add_orders(db, user, number, body.order_ids))


@router.delete("/{number}/orders/{order_id}")
async def remove_order(number: str, order_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    """204 — that was the last order, the document is gone."""
    s = await merged.remove_order(db, user, number, order_id)
    return await merged.view(db, s) if s else Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{number}/invoice")
async def issue_invoice(number: str, body: InvoiceInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.issue_invoice(db, user, number, body))


@router.put("/{number}/invoice")
async def refresh_invoice(number: str, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.refresh_invoice(db, user, number))


@router.post("/{number}/invoice/send")
async def send_invoice(number: str, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.send_again(db, user, number))


@router.delete("/{number}/invoice")
async def cancel_invoice(number: str, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.cancel_invoice(db, user, number))


@router.post("/{number}/payments")
async def pay(number: str, body: MergedPaymentInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.add_payment(db, user, number, body))


@router.post("/{number}/payments/{payment_id}/cancel")
async def cancel_payment(number: str, payment_id: uuid.UUID, body: ReasonInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await merged.view(db, await merged.cancel_payment(db, user, number, payment_id, body.reason))
