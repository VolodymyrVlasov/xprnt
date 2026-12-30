"""Global search of the panel: GET /search?q&limit (admin-v2 features/search/types.ts)."""
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_current_user, get_db
from src.models.user import Users
from src.services import search

router = APIRouter(tags=["search"])


@router.get("/search")
async def global_search(
    q: str = Query("", max_length=200), limit: int = Query(5, ge=1, le=100),
    db: AsyncSession = Depends(get_db), user: Users = Depends(get_current_user),
) -> dict[str, Any]:
    return await search.search(db, user, q, limit)
