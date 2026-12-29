"""«Компанії» and «Права доступу»."""
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.staff import CompaniesState, OwnCompanyInput, OwnCompanyResponse
from src.services.own_companies import company_error, normalize
from src.services.rights import matrix, require_right, save_matrix
from src.services.staff import KYIV, bad, conflict, missing

router = APIRouter(tags=["system"])


def _out(c: OwnCompanies) -> OwnCompanyResponse:
    values = {k: getattr(c, k) for k in OwnCompanyInput.model_fields}
    return OwnCompanyResponse(**{**values, "code": c.code or ""}, id=c.id)


@router.get("/own-companies", response_model=CompaniesState)
async def list_companies(db: AsyncSession = Depends(get_db), _: Users = Depends(require_right("companies"))):
    rows = (await db.execute(select(OwnCompanies).order_by(OwnCompanies.created_at))).scalars().all()
    year = datetime.now(KYIV).year
    # money received in the system joins with «Каса» and «Банк»
    income = {str(c.id): c.other_income["amount"] if c.other_income["year"] == year else 0 for c in rows}
    return CompaniesState(companies=[_out(c) for c in rows], income=income)


@router.put("/own-companies/{company_id}", response_model=OwnCompanyResponse)
async def save_company(
    company_id: str,
    body: OwnCompanyInput,
    db: AsyncSession = Depends(get_db),
    _: Users = Depends(require_right("companies")),
):
    normalize(body)
    if wrong := company_error(body):
        raise bad(wrong)
    rows = (await db.execute(select(OwnCompanies))).scalars().all()
    c = next((x for x in rows if str(x.id) == company_id), None)
    if company_id != "new" and not c:
        raise missing("Компанію не знайдено")
    if not body.is_default and not any(x.is_default for x in rows if x is not c):
        raise bad("Одна компанія має бути за замовчуванням")
    if body.code and any(x.code == body.code for x in rows if x is not c):
        raise conflict("Компанія з таким кодом уже є")
    if not c:
        c = OwnCompanies(id=uuid.uuid4())
        db.add(c)
    for key, value in body.model_dump(by_alias=False, exclude={"other_income", "accounts"}).items():
        setattr(c, key, value)
    c.code = body.code or None
    c.other_income = body.other_income.model_dump(by_alias=True)
    c.accounts = [a.model_dump(by_alias=True) for a in body.accounts]
    try:
        await db.flush()
        if body.is_default:
            await db.execute(update(OwnCompanies).where(OwnCompanies.id != c.id).values(is_default=False))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise conflict("Компанія з таким кодом уже є")
    return _out(c)


@router.get("/system/permissions")
async def get_permissions(db: AsyncSession = Depends(get_db), _: Users = Depends(require_role("admin"))):
    return await matrix(db)


@router.put("/system/permissions")
async def put_permissions(
    body: dict[str, bool], db: AsyncSession = Depends(get_db), _: Users = Depends(require_role("admin"))
):
    await save_matrix(db, body)
    return await matrix(db)
