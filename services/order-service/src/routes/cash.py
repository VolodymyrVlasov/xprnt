"""«Каса»: receipts, shifts, «Оплата», and the connections of the companies."""
import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.money import Receipts
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.module import CheckResult
from src.schemas.money import (
    CashInput, CompanyShift, ConnectionInput, MoneyRules, OutsideInput, PosOrder, PosPage, ReceiptPage, ReceiptRow, ReceiptView,
    SaleInput, ShiftPage, ShiftView,
)
from src.schemas.order import OrderMoney
from src.services import cash, money_settings, receipts
from src.services.access import role_of
from src.services.order_base import OFFICE, find_order, forbidden, order_to_write, visible_ids
from src.services.rights import require_right
from src.services.staff import missing, scope_of

router = APIRouter(tags=["cash"])
allowed = require_right("cash")
admin = [Depends(require_role("admin"))]


async def cashier(user: Users = Depends(allowed)) -> Users:
    if role_of(user) not in OFFICE:
        raise forbidden("Немає доступу до каси")
    return user


async def scope(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(cashier)) -> list[str]:
    return await scope_of(db, user, request)


async def receipt(receipt_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(cashier)) -> Receipts:
    r = await db.get(Receipts, receipt_id)
    if not r or r.branch_id not in await visible_ids(db, user):
        raise missing("Чек не знайдено")
    return r


async def till(company_id: uuid.UUID, branch_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(cashier)):
    if branch_id not in await visible_ids(db, user) or not await db.get(OwnCompanies, company_id):
        raise missing("Касу не знайдено")
    return company_id, branch_id


# ---------------------------------------------------------------- receipts

@router.get("/fiscal/receipts", response_model=ReceiptPage)
async def list_receipts(
    request: Request, cursor: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db), ids: list[str] = Depends(scope),
):
    return await cash.receipts(db, ids, request.query_params, cursor, limit)


@router.get("/fiscal/receipts/errors/count")
async def failed(db: AsyncSession = Depends(get_db), ids: list[str] = Depends(scope)):
    return {"count": await cash.failed_count(db, ids)}


@router.get("/fiscal/orders", response_model=list[OrderMoney])
async def orders_without_receipts(q: str = Query("", max_length=200), db: AsyncSession = Depends(get_db), ids: list[str] = Depends(scope)):
    return await cash.receipt_orders(db, ids, q)


@router.post("/fiscal/receipts", response_model=ReceiptView, status_code=status.HTTP_201_CREATED)
async def issue(body: SaleInput, db: AsyncSession = Depends(get_db), user: Users = Depends(cashier)):
    o = await order_to_write(db, user, body.order_id, office=True)
    return await cash.view(db, await receipts.issue_sale(db, user, o, body))


@router.get("/fiscal/lookup")
async def lookup(orderId: str, number: str = Query(max_length=100), db: AsyncSession = Depends(get_db), _: Users = Depends(cashier)):
    return await receipts.lookup(db, await find_order(db, orderId), number)


@router.post("/fiscal/receipts/outside", response_model=ReceiptView, status_code=status.HTTP_201_CREATED)
async def outside(body: OutsideInput, db: AsyncSession = Depends(get_db), user: Users = Depends(cashier)):
    o = await order_to_write(db, user, body.order_id, office=True)
    return await cash.view(db, await receipts.record_outside(db, user, o, body))


@router.get("/fiscal/receipts/{receipt_id}", response_model=ReceiptView)
async def get_receipt(r: Receipts = Depends(receipt), db: AsyncSession = Depends(get_db)):
    return await cash.view(db, r)


@router.post("/fiscal/receipts/{receipt_id}/retry", response_model=ReceiptView)
async def retry(r: Receipts = Depends(receipt), db: AsyncSession = Depends(get_db), user: Users = Depends(cashier)):
    return await cash.view(db, await receipts.retry(db, user, r))


@router.post("/fiscal/receipts/{receipt_id}/send", response_model=ReceiptView)
async def send(r: Receipts = Depends(receipt), db: AsyncSession = Depends(get_db)):
    await receipts.send_link(db, r)
    return await cash.view(db, r)


# ---------------------------------------------------------------- shifts

@router.get("/fiscal/shifts", response_model=list[CompanyShift], response_model_exclude_unset=True)
async def shifts(db: AsyncSession = Depends(get_db), ids: list[str] = Depends(scope), user: Users = Depends(cashier)):
    return await cash.shifts(db, ids, role_of(user) == "admin")


@router.get("/fiscal/shifts/closed", response_model=ShiftPage)
async def closed(
    cursor: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200), db: AsyncSession = Depends(get_db), ids: list[str] = Depends(scope)
):
    return await cash.closed_shifts(db, ids, cursor, limit)


@router.post("/fiscal/shifts/{company_id}/{branch_id}/cash", response_model=ReceiptRow, status_code=status.HTTP_201_CREATED)
async def move_cash(body: CashInput, at: tuple = Depends(till), db: AsyncSession = Depends(get_db), user: Users = Depends(cashier)):
    return (await cash.rows(db, [await receipts.move_cash(db, user, *at, body)]))[0]


@router.post("/fiscal/shifts/{company_id}/{branch_id}/close", response_model=ShiftView)
async def close(at: tuple = Depends(till), db: AsyncSession = Depends(get_db), user: Users = Depends(cashier)):
    return await cash.shift_view(db, await receipts.close_shift(db, user, *at))


# ---------------------------------------------------------------- «Оплата»

@router.get("/pos/orders", response_model=PosPage)
async def pos_orders(
    tab: str = "pay", q: str = Query("", max_length=200), cursor: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db), ids: list[str] = Depends(scope),
):
    return await cash.pos_orders(db, ids, tab, q, cursor, limit)


@router.get("/pos/orders/{ref}", response_model=PosOrder)
async def pos_order(ref: str, db: AsyncSession = Depends(get_db), _: Users = Depends(cashier)):
    return await cash.pos_order(db, await find_order(db, ref))


# ---------------------------------------------------------------- connections

@router.get("/payment-settings", dependencies=admin)
async def settings(db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await money_settings.view(db)


@router.put("/payment-settings", dependencies=admin)
async def put_rules(body: MoneyRules, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    await money_settings.save_rules(db, body)
    return await money_settings.view(db)


@router.post("/payment-settings/{company_id}/{service}/check", response_model=CheckResult, dependencies=admin)
async def check(company_id: str, service: str, body: ConnectionInput, branchId: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    return await money_settings.check(db, company_id, service, branchId, body)


@router.post("/payment-settings/{company_id}/{service}/accounts", dependencies=admin)
async def bank_accounts(company_id: str, service: str, body: ConnectionInput, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await money_settings.bank_accounts(db, company_id, service, body)


@router.put("/payment-settings/{company_id}/{service}", dependencies=admin)
async def connect(
    company_id: str, service: str, body: ConnectionInput, branchId: Optional[str] = None, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    await money_settings.connect(db, company_id, service, branchId, body)
    return await money_settings.view(db)


@router.delete("/payment-settings/{company_id}/{service}", dependencies=admin)
async def disconnect(company_id: str, service: str, branchId: Optional[str] = None, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    await money_settings.disconnect(db, company_id, service, branchId)
    return await money_settings.view(db)


