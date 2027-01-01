"""«Фінанси» → «Розподіл коштів»: money of the owners, so only for the admin."""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.user import Users
from src.schemas.distribution import (
    DistributionOut, DistributionPage, FinanceChats, FinanceSetup, Obligation, ObligationInput, SaveInput, SendInput,
)
from src.services import finance

admin_only = require_role("admin")
router = APIRouter(prefix="/finance", tags=["finance"], dependencies=[Depends(admin_only)])


@router.get("/setup", response_model=FinanceSetup)
async def get_setup(db: AsyncSession = Depends(get_db)):
    return await finance.setup(db)


@router.put("/setup", response_model=FinanceSetup)
async def put_setup(body: FinanceSetup, db: AsyncSession = Depends(get_db)):
    return await finance.save_setup(db, body)


@router.get("/chats", response_model=FinanceChats)
async def get_chats(db: AsyncSession = Depends(get_db)):
    return await finance.chats(db)


@router.get("/obligations", response_model=list[Obligation])
async def list_obligations(db: AsyncSession = Depends(get_db)):
    return await finance.obligations(db)


@router.put("/obligations/{obligation_id}", response_model=Obligation)
async def put_obligation(obligation_id: uuid.UUID, body: ObligationInput, db: AsyncSession = Depends(get_db)):
    return await finance.save_obligation(db, obligation_id, body)


@router.delete("/obligations/{obligation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_obligation(obligation_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await finance.remove_obligation(db, obligation_id)


@router.get("/distributions", response_model=DistributionPage)
async def list_distributions(cursor: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200), db: AsyncSession = Depends(get_db)):
    return await finance.page(db, cursor, limit)


@router.get("/distributions/latest", response_model=Optional[DistributionOut])
async def latest(db: AsyncSession = Depends(get_db)):
    return await finance.latest(db)


@router.get("/distributions/{distribution_id}", response_model=DistributionOut)
async def get_distribution(distribution_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    return await finance.one(db, distribution_id)


@router.put("/distributions/{distribution_id}", response_model=DistributionOut)
async def put_distribution(distribution_id: uuid.UUID, body: SaveInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    return await finance.save(db, user, distribution_id, body)


@router.delete("/distributions/{distribution_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_distribution(distribution_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await finance.remove(db, distribution_id)


@router.post("/distributions/{distribution_id}/send", response_model=DistributionOut)
async def send_distribution(distribution_id: uuid.UUID, body: SendInput, db: AsyncSession = Depends(get_db)):
    return await finance.send(db, distribution_id, body.text)
