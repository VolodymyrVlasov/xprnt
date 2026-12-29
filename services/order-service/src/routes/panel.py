"""«Друк», «Повідомлення», «Знижки» of the settings."""
from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.user import Users
from src.schemas.panel import DiscountSettings, MessageSettings, PrintInput, PrintSettings
from src.services import panel
from src.services.access import STAFF_ROLES
from src.services.staff import missing, my_branches

router = APIRouter(tags=["settings"])
staff_only = require_role(*STAFF_ROLES)
admin_only = require_role("admin")


async def _branch(db: AsyncSession, user: Users, request: Request) -> str:
    """`?branchId=`, else the one chosen in the header, else the main one of the person"""
    branches, home, _ = await my_branches(db, user)
    ids = {str(b.id) for b in branches}
    asked = request.query_params.get("branchId")
    if asked:
        if asked not in ids:
            raise missing("Філію не знайдено")
        return asked
    header = request.headers.get("x-branch-id")
    return header if header in ids else home


@router.get("/print-settings", response_model=PrintSettings)
async def get_print(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(staff_only)):
    return await panel.print_settings(db, await _branch(db, user, request))


@router.put("/print-settings", response_model=PrintSettings)
async def put_print(body: PrintInput, request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    return await panel.save_print(db, await _branch(db, user, request), body)


@router.get("/message-settings", response_model=MessageSettings)
async def get_messages(db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    return await panel.message_settings(db)


@router.put("/message-settings", response_model=MessageSettings)
async def put_messages(body: MessageSettings, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    return await panel.save_messages(db, body)


@router.get("/discount-settings", response_model=DiscountSettings)
async def get_discounts(db: AsyncSession = Depends(get_db), _: Users = Depends(staff_only)):
    return await panel.discount_settings(db)


@router.put("/discount-settings", response_model=DiscountSettings)
async def put_discounts(body: DiscountSettings, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    return await panel.save_discounts(db, body)
