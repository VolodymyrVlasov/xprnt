"""Import from BAF: the lists of the wizard, the journal of imports with cancelling, old orders (admin-v2 features/baf)."""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db
from src.models.user import Users
from src.schemas.baf import BafIndex, BafOrderView, ImportBody, ImportInfo, ImportResult, JobBody, JobView
from src.services import baf, baf_import, baf_jobs, baf_undo
from src.services.access import role_of
from src.services.order_base import forbidden, sees_prices
from src.services.rights import require_right

router = APIRouter(prefix="/baf", tags=["baf"])
# the right to the journal of orders, then the role
reader = require_right("orders")


def admin(user: Users = Depends(reader)) -> Users:
    if role_of(user) != "admin":
        raise forbidden("Імпорт доступний лише адміністратору")
    return user


async def seller(db: AsyncSession = Depends(get_db), user: Users = Depends(reader)) -> Users:
    if role_of(user) not in ("admin", "manager") or not await sees_prices(db, user):
        raise forbidden("Замовлення з BAF бачать менеджер і адміністратор")
    return user


@router.get("/index", response_model=BafIndex)
async def index(db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await baf.index(db)


@router.post("/preview", response_model=ImportResult)
async def preview(body: ImportBody, request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(admin)):
    return await baf_import.run(db, user, request, body, write=False)


@router.post("/import", response_model=ImportResult)
async def write(body: ImportBody, request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(admin)):
    return await baf_import.run(db, user, request, body, write=True)


@router.post("/jobs", response_model=JobView, status_code=202)
async def start(body: JobBody, request: Request, user: Users = Depends(admin)):
    """The same preview or import, without waiting for it: a large file takes minutes."""
    return baf_jobs.start(request, user, body.body, body.write).view()


@router.get("/jobs/current", response_model=Optional[JobView])
async def current(user: Users = Depends(admin)):
    job = baf_jobs.current(user.id)
    return job and job.view()


@router.get("/jobs/{job_id}", response_model=JobView)
async def job(job_id: uuid.UUID, user: Users = Depends(admin)):
    return baf_jobs.find(user.id, job_id).view()


@router.delete("/jobs/{job_id}", status_code=204)
async def dismiss(job_id: uuid.UUID, user: Users = Depends(admin)):
    """The result was seen."""
    baf_jobs.forget(user.id, job_id)


@router.get("/imports", response_model=list[ImportInfo])
async def imports(db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await baf.imports(db)


@router.post("/imports/{import_id}/undo", response_model=list[ImportInfo])
async def undo(import_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(admin)):
    baf_jobs.free()
    await baf_undo.undo(db, user, import_id)
    return await baf.imports(db)


@router.get("/orders", response_model=list[BafOrderView])
async def orders(only_open: str = Query("", alias="open"), db: AsyncSession = Depends(get_db), _: Users = Depends(seller)):
    return await baf.listed(db, only_open == "1")


@router.get("/orders/{id_}", response_model=BafOrderView)
async def order(id_: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(seller)):
    return (await baf.views(db, [await baf.find(db, id_)]))[0]
