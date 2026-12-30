"""«Префлайт» and «Імпозинг»: the journals are for the prepress and the admin, a report for everybody who sees orders."""
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.user import Users
from src.schemas.prepress import ApproveInput, ParamsInput, TechInput
from src.services import prepress
from src.services.rights import require_right

router = APIRouter(tags=["prepress"])
seen = [Depends(require_right("orders"))]
checking = require_right("preflight")
laying = require_right("imposition")


@router.get("/preflight")
async def preflight_journal(
    request: Request, tab: str = "errors", q: str = Query("", max_length=200), from_: Optional[date] = Query(None, alias="from"),
    to: Optional[date] = None, profiles: Optional[str] = None, results: Optional[str] = None, cursor: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200), db: AsyncSession = Depends(get_db), user: Users = Depends(checking),
):
    return await prepress.preflight_journal(db, user, request, tab, q, from_, to, profiles, results, cursor, limit)


@router.get("/preflight/count")
async def preflight_count(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(checking)):
    return {"count": await prepress.error_count(db, user, request)}


@router.get("/preflight/profiles", dependencies=[Depends(checking)])
async def profiles(db: AsyncSession = Depends(get_db)):
    return await prepress.profiles(db)


@router.put("/preflight/profiles/base", dependencies=[Depends(require_role("admin"))])
async def put_base(body: TechInput, db: AsyncSession = Depends(get_db)):
    if not body.colorModels or not body.formats:
        raise prepress.bad("Виберіть кольори й формати")
    return await prepress.save_base(db, body.model_dump(mode="json"))


@router.get("/preflight/{ref}", dependencies=seen)
async def preflight_report(ref: str, db: AsyncSession = Depends(get_db)):
    return await prepress.preflight_report(db, ref)


@router.post("/preflight/{ref}/check")
async def check(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(checking)):
    return await prepress.check_again(db, user, ref)


@router.post("/preflight/{ref}/approve")
async def approve(ref: str, body: ApproveInput, db: AsyncSession = Depends(get_db), user: Users = Depends(checking)):
    return await prepress.approve(db, user, ref, body.reason)


@router.post("/preflight/{ref}/file")
async def replace(ref: str, file: UploadFile = File(), db: AsyncSession = Depends(get_db), user: Users = Depends(checking)):
    return await prepress.replace_file(db, user, ref, file)


@router.get("/imposition")
async def imposition_journal(
    request: Request, tab: str = "queue", q: str = Query("", max_length=200), from_: Optional[date] = Query(None, alias="from"),
    to: Optional[date] = None, sheets: Optional[str] = None, machines: Optional[str] = None, states: Optional[str] = None,
    cursor: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200), db: AsyncSession = Depends(get_db), user: Users = Depends(laying),
):
    return await prepress.imposition_journal(db, user, request, tab, q, from_, to, sheets, machines, states, cursor, limit)


@router.get("/imposition/{ref}", dependencies=seen)
async def imposition_report(ref: str, db: AsyncSession = Depends(get_db)):
    return await prepress.imposition_report(db, ref)


@router.get("/imposition/{ref}/setup", dependencies=[Depends(laying)])
async def setup(ref: str, db: AsyncSession = Depends(get_db)):
    return await prepress.setup(db, ref)


@router.post("/imposition/{ref}/preview", dependencies=[Depends(laying)])
async def preview(ref: str, body: ParamsInput, db: AsyncSession = Depends(get_db)):
    return await prepress.preview(db, ref, body.model_dump())


@router.put("/imposition/{ref}/params")
async def put_params(ref: str, body: ParamsInput, db: AsyncSession = Depends(get_db), user: Users = Depends(laying)):
    return await prepress.set_params(db, user, ref, body.model_dump())


@router.post("/imposition/{ref}/run")
async def run(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(laying)):
    return await prepress.run_again(db, user, ref)
