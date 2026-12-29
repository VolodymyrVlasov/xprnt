"""«Банк»: operations of the statements, whom they pay for, accounts of the companies."""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db
from src.models.bank import BankOperations
from src.models.user import Users
from src.schemas.bank import (
    AllocateInput, BankAccount, IncomeInput, OperationPage, OperationView, ReasonInput, RefundInput, SyncResult, Target,
)
from src.services import bank, bank_feed
from src.services.access import role_of
from src.services.order_base import OFFICE, forbidden
from src.services.rights import require_right
from src.services.staff import missing

router = APIRouter(prefix="/bank", tags=["bank"])
allowed = require_right("bank")


async def office(user: Users = Depends(allowed)) -> Users:
    if role_of(user) not in OFFICE:
        raise forbidden("Немає доступу до банку")
    return user


@router.get("/operations", response_model=OperationPage, dependencies=[Depends(office)])
async def list_operations(
    request: Request, cursor: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200), db: AsyncSession = Depends(get_db)
):
    return await bank.operations(db, request.query_params, cursor, limit)


@router.get("/operations/new/count", dependencies=[Depends(office)])
async def new_count(db: AsyncSession = Depends(get_db)):
    return {"count": await bank.new_count(db)}


@router.get("/accounts", response_model=list[BankAccount], response_model_exclude_unset=True)
async def accounts(db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await bank.accounts(db, role_of(user) == "admin")


@router.get("/targets", response_model=list[Target], dependencies=[Depends(office)])
async def targets(operationId: Optional[uuid.UUID] = None, q: str = Query("", max_length=200), db: AsyncSession = Depends(get_db)):
    return await bank.targets(db, operationId, q)


@router.post("/sync", response_model=SyncResult, dependencies=[Depends(office)])
async def sync(db: AsyncSession = Depends(get_db)):
    return await bank_feed.sync(db)


@router.post("/operations", response_model=OperationView, status_code=status.HTTP_201_CREATED)
async def add_income(body: IncomeInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await bank.operation_view(db, await bank.add_income(db, user, body))


@router.get("/operations/{operation_id}", response_model=OperationView, dependencies=[Depends(office)])
async def get_operation(operation_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    op = await db.get(BankOperations, operation_id)
    if not op:
        raise missing("Операцію не знайдено")
    return await bank.operation_view(db, op)


@router.post("/operations/{operation_id}/allocate", response_model=OperationView)
async def allocate(operation_id: uuid.UUID, body: AllocateInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    op = await bank.locked(db, operation_id)
    await bank.allocate(db, user, op, body.items)
    await db.commit()
    return await bank.operation_view(db, op)


@router.post("/operations/{operation_id}/unallocate", response_model=OperationView)
async def unallocate(operation_id: uuid.UUID, body: ReasonInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    op = await bank.locked(db, operation_id)
    await bank.unallocate(db, user, op, body.reason)
    await db.commit()
    return await bank.operation_view(db, op)


@router.post("/operations/{operation_id}/refund", response_model=OperationView)
async def refund(operation_id: uuid.UUID, body: RefundInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    op = await bank.locked(db, operation_id)
    bank.prepare_refund(user, op, body)
    await db.commit()
    return await bank.operation_view(db, op)
