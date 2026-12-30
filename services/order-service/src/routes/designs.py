"""Product Designer (everybody who sells or makes products) and «Лекала» (the admin changes them)."""
import uuid

from fastapi import APIRouter, Depends, File, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.user import Users
from src.routes.constructor import can_calculate
from src.schemas.design import DesignInput, DesignSettingsInput, GarmentImport, GarmentInput, GarmentOut, RunInput
from src.services import designs, garments
from src.services.files import file_url, path_of, save_file
from src.services.staff import bad

router = APIRouter(tags=["designs"])
admin_only = require_role("admin")
staff = [Depends(can_calculate)]
PHOTO_MB = 15


# ---------------------------------------------------------------- settings and fonts

@router.get("/designs/settings", dependencies=staff)
async def get_settings(db: AsyncSession = Depends(get_db)):
    return await designs.settings_view(db)


@router.put("/designs/settings", dependencies=[Depends(admin_only)])
async def put_settings(body: DesignSettingsInput, db: AsyncSession = Depends(get_db)):
    return await designs.save_settings(db, body)


@router.post("/designs/fonts", status_code=status.HTTP_201_CREATED)
async def upload_font(file: UploadFile = File(), db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    return await designs.add_font(db, user, file)


# ---------------------------------------------------------------- files

@router.get("/designs/files")
async def list_files(db: AsyncSession = Depends(get_db), user: Users = Depends(can_calculate)):
    return await designs.my_files(db, user)


@router.post("/designs/files", status_code=status.HTTP_201_CREATED)
async def upload(file: UploadFile = File(), db: AsyncSession = Depends(get_db), user: Users = Depends(can_calculate)):
    return await designs.add_file(db, user, file)


@router.get("/designs/files/{file_id}/original", dependencies=staff)
async def get_original(file_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    """The file of the client as it came: only for the staff, a client sees the preview."""
    row = await designs.original_of(db, file_id)
    headers = {"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"}
    return FileResponse(path_of(row.id), media_type="application/octet-stream", filename=row.name, headers=headers)


@router.post("/designs/files/{file_id}/preflight", dependencies=staff)
async def preflight(file_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    return await designs.check_file(db, file_id)


@router.post("/designs/files/{file_id}/remove-background")
async def remove_background(file_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(can_calculate)):
    return {"url": await designs.remove_background(db, user, file_id)}


@router.post("/modules/{module_id}/run")
async def run_module(module_id: str, body: RunInput, db: AsyncSession = Depends(get_db), user: Users = Depends(can_calculate)):
    return {"url": await designs.run(db, user, module_id, body.file_id, body.values)}


# ---------------------------------------------------------------- designs

@router.get("/designs/{design_id}", dependencies=staff)
async def get_design(design_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    return await designs.get_design(db, design_id)


@router.put("/designs/{design_id}")
async def put_design(design_id: uuid.UUID, body: DesignInput, db: AsyncSession = Depends(get_db), user: Users = Depends(can_calculate)):
    return await designs.save_design(db, user, design_id, body)


# ---------------------------------------------------------------- «Лекала»

@router.get("/garment-templates", response_model=list[GarmentOut], response_model_exclude_none=True, dependencies=staff)
async def list_templates(db: AsyncSession = Depends(get_db)):
    return [garments.template_out(t) for t in await garments.templates(db)]


@router.post("/garment-templates", response_model=GarmentOut, response_model_exclude_none=True, status_code=status.HTTP_201_CREATED)
async def add_template(body: GarmentInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    return garments.template_out(await garments.save(db, user, body))


@router.post("/garment-templates/import", response_model=list[GarmentOut], response_model_exclude_none=True)
async def import_templates(body: GarmentImport, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    return [garments.template_out(t) for t in await garments.import_all(db, user, body)]


@router.post("/garment-templates/photos", status_code=status.HTTP_201_CREATED)
async def upload_photo(file: UploadFile = File(), db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    """The shirt without its background, cut by the panel."""
    if file.content_type not in ("image/webp", "image/png"):
        raise bad("Потрібне фото WebP або PNG")
    return {"url": file_url((await save_file(db, file, user.id, PHOTO_MB)).id)}


@router.put("/garment-templates/{template_id}", response_model=GarmentOut, response_model_exclude_none=True)
async def put_template(template_id: uuid.UUID, body: GarmentInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    return garments.template_out(await garments.save(db, user, body, template_id))


@router.delete("/garment-templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(admin_only)])
async def delete_template(template_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await garments.remove(db, template_id)
