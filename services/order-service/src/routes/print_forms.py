"""«Друковані форми» of orders. Receipts and the act of reconciliation come with «Каса»."""
from typing import Any

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db
from src.models.user import Users
from src.schemas.order import IssuedInput
from src.services import order_docs
from src.services.rights import require_right

router = APIRouter(prefix="/print-forms", tags=["print forms"])


@router.get("/documents")
async def documents(
    refs: str = "", db: AsyncSession = Depends(get_db), user: Users = Depends(require_right("orders"))
) -> dict[str, Any]:
    """`refs` — numbers of orders."""
    return await order_docs.pack(db, user, [r for r in refs.split(",") if r][:100])


@router.post("/issued", status_code=status.HTTP_204_NO_CONTENT)
async def issued(body: list[IssuedInput], db: AsyncSession = Depends(get_db), user: Users = Depends(require_right("orders"))):
    await order_docs.issue(db, user, body)
