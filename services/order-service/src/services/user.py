import uuid

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.user import Users
from src.repository.user import user_repo
from src.schemas.user import UserUpdate


async def update_user(db: AsyncSession, user_id: uuid.UUID, data: UserUpdate) -> Users:
    user = await user_repo.get(db, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return await user_repo.update(db, user, data.model_dump(exclude_none=True))
