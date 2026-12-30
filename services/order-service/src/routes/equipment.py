"""«Обладнання». Everybody with the section reads it and reports breakdowns, the admin changes it."""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query, Request, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.equipment import Equipment, EquipmentEvents, EquipmentFolders
from src.models.staff import Branches
from src.models.user import Users
from src.routes.office import full_name
from src.schemas.equipment import (
    DuplicateInput,
    EquipmentDetail,
    EquipmentInput,
    EquipmentRow,
    EventInput,
    EventOut,
    FolderInput,
    FolderMove,
    FolderOut,
)
from src.schemas.nomenclature import EquipmentPage
from src.services import bell, constructor, equipment as eq
from src.services import nomenclature as nom
from src.services.access import STAFF_ROLES, role_of
from src.services.files import file_url, files_by_id, save_file
from src.services.office import current_fx
from src.services.rights import has_right, require_right
from src.services.staff import all_branches, bad, conflict, missing, my_branches, scope_of
from src.utils.sorting import page_of

router = APIRouter(prefix="/equipment", tags=["equipment"])
can_read = require_right("equipment")
admin_only = require_role("admin")
NOT_FOUND = "Обладнання не знайдено"


async def _visible(db: AsyncSession, user: Users, id_: uuid.UUID, lock: bool = False) -> Equipment:
    """a machine of a branch the person may see"""
    e = await eq.machine_of(db, id_, lock)
    if not e or e.branch_id not in {b.id for b in (await my_branches(db, user))[0]}:
        raise missing(NOT_FOUND)
    return e


async def _detail(db: AsyncSession, user: Users, e: Equipment) -> EquipmentDetail:
    return eq.detail(
        e, await current_fx(db), await has_right(db, user, "fin:finance"), await has_right(db, user, "fin:prices")
    )


@router.get("")
async def for_nomenclature(db: AsyncSession = Depends(get_db), _: Users = Depends(require_role(*STAFF_ROLES))):
    """Machines as the nomenclature binds them: the options are the modes."""
    machines = await eq.all_machines(db)
    names = eq.machine_names(machines, await all_branches(db))
    keys = ("id", "name", "required", "toggleable")
    return [
        {"id": str(e.id), "name": names[e.id], "short": e.short_name or e.name, "modes": [{k: o[k] for k in keys} for o in e.options]}
        for e in machines
    ]


@router.get("/items", response_model=EquipmentPage)
async def list_items(
    request: Request,
    folderId: Optional[str] = None,
    q: str = "",
    carrier: str = "",
    states: str = "",
    status: str = "",
    sort: str = "name_asc",
    cursor: str = Query("0", max_length=9),
    limit: int = Query(50, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    user: Users = Depends(can_read),
):
    scope = set(await scope_of(db, user, request))
    rows = [e for e in await eq.all_machines(db) if str(e.branch_id) in scope]
    if folderId:
        folders = await eq.all_folders(db)
        start = next((f.id for f in folders if str(f.id) == folderId), None)
        inside = eq.with_nested(folders, start) if start else set()
        rows = [e for e in rows if e.folder_id in inside]
    text = q.strip().lower()
    if len(text) >= 2:
        rows = [e for e in rows if any(text in x.lower() for x in (e.name, e.short_name, *(o["name"] for o in e.options)))]
    if carrier:
        rows = [e for e in rows if e.carrier in carrier.split(",")]
    if states:
        rows = [e for e in rows if e.status in states.split(",")]
    counts = {"all": len(rows)} | {s: sum(e.status == s for e in rows) for s in ("working", "repair")}
    if status in ("working", "repair"):
        rows = [e for e in rows if e.status == status]
    key, _, direction = sort.partition("_")
    if direction == "desc":
        rows.reverse()
    if key == "status":
        # stable: the names keep their order inside of a status
        rows.sort(key=lambda e: e.status, reverse=direction == "desc")
    page, after = page_of(rows, cursor, limit)
    return EquipmentPage(total=len(rows), items=[eq.row(e) for e in page], next_cursor=after, counts=counts)


async def _save(db: AsyncSession, e: Equipment, b: EquipmentInput) -> None:
    eq.check_equipment(b)
    await eq.fill(db, e, b)


@router.post("/items", response_model=EquipmentDetail, status_code=status.HTTP_201_CREATED)
async def create(
    body: EquipmentInput, request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)
):
    scope = await scope_of(db, user, request)
    wanted = body.branch_id or (scope[0] if len(scope) == 1 else "")
    branch = next((b for b in await all_branches(db) if str(b.id) == wanted), None)
    if not branch:
        raise bad("Виберіть філію")
    folder = await db.get(EquipmentFolders, body.folder_id) if body.folder_id else None
    e = Equipment(id=uuid.uuid4(), branch_id=branch.id, folder_id=folder.id if folder else None, status="working")
    await _save(db, e, body)
    db.add(e)
    await db.commit()
    return await _detail(db, user, e)


@router.get("/items/{id_}", response_model=EquipmentDetail)
async def get_one(id_: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(can_read)):
    return await _detail(db, user, await _visible(db, user, id_))


@router.put("/items/{id_}", response_model=EquipmentDetail)
async def update(
    id_: uuid.UUID, body: EquipmentInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)
):
    """The folder and the status are not changed here. Work planned on a machine that moves is checked with «Графік»."""
    e = await _visible(db, user, id_, lock=True)
    old = {o["id"]: o["name"] for o in e.options}
    await _save(db, e, body)
    if body.branch_id and body.branch_id != str(e.branch_id):
        branches = {str(b.id): b for b in await all_branches(db)}
        to = branches.get(body.branch_id)
        if not to:
            raise bad("Філію не знайдено")
        comment = f"{branches[str(e.branch_id)].name} → {to.name}"
        db.add(EquipmentEvents(equipment_id=e.id, type="moved", comment=comment, photos=[], author=full_name(user)))
        e.branch_id = to.id
    options = {o["id"]: o["name"] for o in e.options}
    if old.keys() - options.keys():
        await nom.drop_options(db, str(e.id), old.keys() - options.keys())
    await constructor.follow_options(db, old, options)
    await db.commit()
    return await _detail(db, user, e)


@router.post("/items/{id_}/duplicate", response_model=EquipmentDetail, status_code=status.HTTP_201_CREATED)
async def duplicate(
    id_: uuid.UUID, body: DuplicateInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)
):
    src = await _visible(db, user, id_)
    branch = await db.get(Branches, body.branch_id) if body.branch_id else await db.get(Branches, src.branch_id)
    if not branch:
        raise bad("Філію не знайдено")
    own = {"id", "branch_id", "name", "status", "created_at", "updated_at"}
    values = {a.key: getattr(src, a.key) for a in Equipment.__mapper__.column_attrs if a.key not in own}
    name = f"{src.name} (копія)" if branch.id == src.branch_id else src.name
    copy = Equipment(**values, id=uuid.uuid4(), branch_id=branch.id, name=name, status="working")
    db.add(copy)
    await db.commit()
    return await _detail(db, user, copy)


@router.put("/items/{id_}/folder", response_model=EquipmentRow)
async def move_to_folder(
    id_: uuid.UUID, body: FolderMove, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)
):
    e = await _visible(db, user, id_)
    if body.folder_id and not await db.get(EquipmentFolders, body.folder_id):
        raise bad("Папку не знайдено")
    e.folder_id = body.folder_id
    await db.commit()
    return eq.row(e)


# ---------------------------------------------------------------- folders

def _folder(f: EquipmentFolders, count: int = 0) -> FolderOut:
    return FolderOut(id=f.id, parent_id=f.parent_id, name=f.name, order=f.position, count=count)


@router.get("/folders", response_model=list[FolderOut])
async def list_folders(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(can_read)):
    scope = set(await scope_of(db, user, request))
    where = [e.folder_id for e in await eq.all_machines(db) if str(e.branch_id) in scope]
    folders = await eq.all_folders(db)

    def count(f: EquipmentFolders) -> int:
        inside = eq.with_nested(folders, f.id)
        return sum(x in inside for x in where)

    return [_folder(f, count(f)) for f in folders]


@router.post("/folders", response_model=FolderOut, status_code=status.HTTP_201_CREATED)
async def create_folder(body: FolderInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    folders = await eq.all_folders(db)
    if not body.name:
        raise bad("Вкажіть назву")
    if body.parent_id and all(f.id != body.parent_id for f in folders):
        raise bad("Папку не знайдено")
    siblings = [f.position for f in folders if f.parent_id == body.parent_id]
    f = EquipmentFolders(id=uuid.uuid4(), parent_id=body.parent_id, name=body.name, position=max(siblings, default=-1) + 1)
    db.add(f)
    await db.commit()
    return _folder(f)


@router.put("/folders/{id_}", response_model=FolderOut)
async def update_folder(
    id_: uuid.UUID, body: FolderInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)
):
    folders = await eq.all_folders(db)
    f = next((x for x in folders if x.id == id_), None)
    if not f:
        raise missing("Папку не знайдено")
    if "name" in body.model_fields_set:
        if not body.name:
            raise bad("Вкажіть назву")
        f.name = body.name
    if "parent_id" in body.model_fields_set:
        if body.parent_id and all(x.id != body.parent_id for x in folders):
            raise bad("Папку не знайдено")
        if body.parent_id in eq.with_nested(folders, f.id):
            raise bad("Папку не можна перемістити в саму себе чи у вкладену")
        f.parent_id = body.parent_id
    await db.commit()
    return _folder(f)


@router.delete("/folders/{id_}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_folder(id_: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    """Its machines stay without a folder, its subfolders move to its parent."""
    folders = await eq.all_folders(db)
    f = next((x for x in folders if x.id == id_), None)
    if not f:
        raise missing("Папку не знайдено")
    for x in folders:
        if x.parent_id == f.id:
            x.parent_id = f.parent_id
    for e in await eq.all_machines(db):
        if e.folder_id == f.id:
            e.folder_id = None
    await db.flush()
    await db.delete(f)
    await db.commit()


# ---------------------------------------------------------------- events: the status is the type of the latest one

def _event(ev: EquipmentEvents, finance: bool) -> EventOut:
    keys = [k for k in EventOut.model_fields if k != "photos"]
    out = EventOut(**{k: getattr(ev, k) for k in keys}, photos=[{**p, "url": file_url(p["id"])} for p in ev.photos])
    if not finance:
        out.repair_cost = out.repair_cost_uah = None
    return out


@router.get("/items/{id_}/events", response_model=list[EventOut], response_model_exclude_none=True)
async def list_events(id_: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(can_read)):
    await _visible(db, user, id_)
    q = select(EquipmentEvents).where(EquipmentEvents.equipment_id == id_).order_by(EquipmentEvents.at.desc())
    finance = await has_right(db, user, "fin:finance")
    return [_event(ev, finance) for ev in (await db.execute(q)).scalars()]


@router.post("/items/{id_}/events", status_code=status.HTTP_201_CREATED)
async def create_event(
    id_: uuid.UUID, body: EventInput, db: AsyncSession = Depends(get_db), user: Users = Depends(can_read)
):
    e = await _visible(db, user, id_, lock=True)
    broken = body.type == "breakdown"
    if not body.comment:
        raise bad("Опишіть, що сталось" if broken else "Опишіть, що відремонтовано")
    if broken == (e.status == "repair"):
        raise conflict("Обладнання вже в ремонті" if broken else "Обладнання вже працює")
    photos = await files_by_id(db, body.photo_ids)
    if len(photos) != len(set(body.photo_ids)):
        raise bad("Фото не знайдено, завантажте ще раз")
    ev = EquipmentEvents(
        id=uuid.uuid4(),
        equipment_id=e.id,
        type=body.type,
        comment=body.comment,
        photos=[{"id": str(i), "name": photos[i].name} for i in dict.fromkeys(body.photo_ids)],
        order_id=body.order_id,
        order_item_id=body.order_item_id,
        author=full_name(user),
    )
    if not broken:
        ev.currency = body.currency or "UAH"
        ev.repair_cost = body.repair_cost or 0
        ev.repair_cost_uah = ev.repair_cost * (await current_fx(db))[ev.currency]
    db.add(ev)
    e.status = "repair" if broken else "working"
    if broken:
        await bell.broken(db, user, e.id, e.name, body.comment)
    await db.commit()
    out = _event(ev, await has_right(db, user, "fin:finance"))
    return {"id": str(ev.id), "status": e.status, "event": out.model_dump(by_alias=True, mode="json", exclude_none=True)}


@router.get("/usage")
async def usage(
    equipmentId: uuid.UUID, optionId: str, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)
):
    """Where an option is used: a warning before it is deleted."""
    nodes = await nom.load_nodes(db)
    machine = str(equipmentId)
    groups = [g for g in (await nom.load_groups(db)).values() if nom.uses_option(g.finishing, machine, optionId)]
    items = [i for i in await nom.load_items(db) if nom.uses_option(i.finishing, machine, optionId)]
    return {
        "groups": [{"id": str(g.id), "name": nodes[g.id].name} for g in groups],
        "items": [{"id": i.id, "name": i.name} for i in items],
        "products": (await constructor.option_usage(db)).get((machine, optionId), []),
    }


@router.post("/files", status_code=status.HTTP_201_CREATED)
async def upload(file: UploadFile, db: AsyncSession = Depends(get_db), user: Users = Depends(can_read)):
    """Pictures and training files of the admin, photos of a breakdown from everybody."""
    row = await save_file(db, file, user.id, 200 if role_of(user) == "admin" else 10)
    return {"id": str(row.id), "name": row.name, "size": row.size, "url": file_url(row.id)}
