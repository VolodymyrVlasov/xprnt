"""Short lists an order is filled in with."""
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.user import Users
from src.services.access import STAFF_ROLES, role_of
from src.services.order_base import own_companies, short_name
from src.services.order_money import income_of
from src.services.own_companies import income_limit
from src.services.staff import today

router = APIRouter(prefix="/references", tags=["references"])
staff = require_role(*STAFF_ROLES)
TAX = {"single2": "2 група ЄП", "single3": "3 група ЄП", "general": "Загальна система"}


@router.get("/organizations")
async def organizations(db: AsyncSession = Depends(get_db), user: Users = Depends(staff)) -> list[dict[str, Any]]:
    """Own companies to sell from. The income itself is for the admin, the others see only that the limit is close."""
    rows, year = await own_companies(db), today().year
    income = await income_of(db, rows, year)
    out = []
    for c in rows:
        limit, got = income_limit(c.tax, year), float(income[c.id])
        used = 0 if limit is None else got / limit
        row = {
            "id": c.id, "name": short_name(c), "sub": f"{TAX[c.tax]} · {'платник ПДВ' if c.vat else 'без ПДВ'}",
            "tax": c.tax, "vat": c.vat, "retail": c.retail, "isDefault": c.is_default,
            "limit": "over" if used >= 1 else "near" if used >= 0.8 else "ok",
        }
        if role_of(user) == "admin":
            row["limitLeft"] = None if limit is None else round(limit - got, 2)
        out.append(row)
    return out


@router.get("/delivery-types")
async def delivery_types(_: Users = Depends(staff)) -> list[dict[str, str]]:
    return [{"id": "pickup", "name": "Самовивіз"}, {"id": "np", "name": "Нова Пошта"}, {"id": "taxi", "name": "Таксі"}]


@router.get("/payment-types")
async def payment_types(_: Users = Depends(staff)) -> list[dict[str, str]]:
    return [
        {"id": "cash", "name": "Готівка", "sub": "каса філії"},
        {"id": "card", "name": "Термінал", "sub": "monobank на телефоні"},
        {"id": "liqpay", "name": "LiqPay", "sub": "посилання / картка"},
        {"id": "monopay", "name": "Monopay", "sub": "посилання / QR"},
        {"id": "bank", "name": "Безготівка", "sub": "рахунок-фактура"},
    ]
