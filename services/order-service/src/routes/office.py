"""«Курси валют», «Довідники» and the uploaded files."""
import uuid

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.equipment import StoredFiles
from src.models.user import Users
from src.schemas.office import Dictionaries, Rates, RatesInput, RatesPreview, RatesState
from src.services import files, office
from src.services.access import STAFF_ROLES
from src.services.staff import missing

router = APIRouter(tags=["office"])
staff_only = require_role(*STAFF_ROLES)
admin_only = require_role("admin")


def full_name(user: Users) -> str:
    return f"{user.name} {user.lastname or ''}".strip()


@router.get("/settings/fx")
async def fx(db: AsyncSession = Depends(get_db), _: Users = Depends(staff_only)):
    return await office.current_fx(db)


@router.get("/exchange-rates", response_model=RatesState)
async def get_rates(db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    return await office.rates_state(db)


@router.post("/exchange-rates/preview", response_model=RatesPreview)
async def preview(body: Rates, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    return await office.preview_rates(db, body)


@router.put("/exchange-rates", response_model=RatesState)
async def put_rates(body: RatesInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    await office.save_rates(db, body, full_name(user))
    return await office.rates_state(db)


@router.get("/suppliers")
async def suppliers(db: AsyncSession = Depends(get_db), _: Users = Depends(staff_only)):
    return [{"id": s.id, "name": s.name} for s in await office.suppliers(db)]


@router.get("/dictionaries", response_model=Dictionaries)
async def get_dictionaries(db: AsyncSession = Depends(get_db), _: Users = Depends(staff_only)):
    return await office.dictionaries(db)


@router.put("/dictionaries", response_model=Dictionaries)
async def put_dictionaries(body: Dictionaries, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    await office.save_dictionaries(db, user, body)
    return await office.dictionaries(db)


@router.get("/files/{file_id}")
async def get_file(file_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    row = await db.get(StoredFiles, file_id)
    if not row or not files.path_of(file_id).is_file():
        raise missing("Файл не знайдено")
    shown = row.type in files.SHOWN
    return FileResponse(
        files.path_of(file_id),
        media_type=row.type if shown else "application/octet-stream",
        filename=row.name,
        content_disposition_type="inline" if shown else "attachment",
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=31536000, immutable"},
    )
