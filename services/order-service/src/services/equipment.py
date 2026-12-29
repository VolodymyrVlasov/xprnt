"""Rules of «Обладнання». There is no kind of a machine: what it can do is its options, limits and cost."""
import uuid
from typing import Any, Iterable, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.equipment import Equipment, EquipmentFolders
from src.models.staff import Branches
from src.schemas.equipment import EquipmentDetail, EquipmentInput, EquipmentRow
from src.services.files import file_url, files_by_id
from src.services.pricing import Fx, amort_per_unit, option_prices
from src.services.staff import bad
from src.utils.sorting import by_name


async def all_machines(db: AsyncSession) -> list[Equipment]:
    """by the name, Latin before Cyrillic"""
    return sorted((await db.execute(select(Equipment))).scalars(), key=lambda e: (by_name(e.name), str(e.id)))


async def all_folders(db: AsyncSession) -> list[EquipmentFolders]:
    q = select(EquipmentFolders).order_by(EquipmentFolders.position, EquipmentFolders.created_at)
    return list((await db.execute(q)).scalars())


def with_nested(folders: Iterable[Any], folder_id: uuid.UUID) -> set[uuid.UUID]:
    """the folder and every folder nested in it"""
    folders = list(folders)
    out = {folder_id}
    while more := {f.id for f in folders if f.parent_id in out} - out:
        out |= more
    return out


def check_equipment(b: EquipmentInput) -> None:
    if not b.name:
        raise bad("Вкажіть назву")
    if bool(b.amort_cost) != bool(b.amort_units):
        raise bad("Амортизація: заповніть і вартість, і ресурс")
    if b.carrier == "sheet" and b.length_units:
        lengths = [r.max_length_mm for r in b.length_units]
        if len(set(lengths)) != len(lengths):
            raise bad("Довжини не повинні повторюватися")
        if max(lengths) < max(b.max_w or 0, b.max_h or 0):
            raise bad("Остання довжина має бути не меншою за макс. формат")
    if not all(o.name for o in b.options):
        raise bad("Вкажіть назву опції")
    for m in b.training_materials:
        # javascript: in a link would run in the panel
        if m.type == "link" and not (m.url or "").lower().startswith(("https://", "http://")):
            raise bad("Посилання має починатися з https://")
        if m.type == "file" and not m.file_id:
            raise bad("Файл не завантажено")


async def fill(db: AsyncSession, e: Equipment, b: EquipmentInput) -> None:
    """Writes the card into the row; the branch, the folder of an old machine and the status are not touched."""
    files = {m.file_id for m in b.training_materials if m.type == "file" and m.file_id}
    if b.image_id:
        files.add(b.image_id)
    if files - set(await files_by_id(db, files)):
        raise bad("Файл не знайдено, завантажте ще раз")
    sheet = b.carrier == "sheet"
    e.name, e.short_name, e.description, e.unit = b.name, b.short_name, b.description, b.unit
    e.image_id, e.icon = b.image_id, None if b.image_id else (b.icon or "printer")
    e.carrier = b.carrier
    for key in ("min_w", "min_h", "max_w", "max_h"):
        setattr(e, key, getattr(b, key) if sheet else None)
    for key in ("roll_min_w", "roll_max_w"):
        setattr(e, key, None if sheet else getattr(b, key))
    e.margins = b.margins.model_dump(by_alias=True)
    rows = sorted(b.length_units, key=lambda r: r.max_length_mm) if sheet else []
    e.length_units = [r.model_dump(by_alias=True) for r in rows]
    e.amort_cost, e.amort_currency, e.amort_units = b.amort_cost or None, b.amort_currency, b.amort_units or None
    known = {o["id"] for o in e.options or []}
    options, taken = [], set()
    for o in b.options:
        row = o.model_dump(by_alias=True)
        if o.id not in known or o.id in taken:
            row["id"] = str(uuid.uuid4())
        taken.add(row["id"])
        if not sheet:
            row["maxLengthMm"] = None
        # a required option is always in the calculation
        row["toggleable"] = o.toggleable and not o.required
        options.append(row)
    e.options = options
    e.training_materials = [
        {**m.model_dump(by_alias=True, mode="json", exclude_none=True), "id": m.id or str(uuid.uuid4())}
        for m in b.training_materials
    ]


def detail(e: Equipment, fx: Fx, finance: bool, prices: bool) -> EquipmentDetail:
    amort = amort_per_unit(e.amort_cost, e.amort_units, e.amort_currency, fx)
    hidden = {} if finance else {"cost": None, "multipliers": None, "rounding": None}
    values = {k: getattr(e, k) for k in EquipmentInput.model_fields if k not in ("options", "training_materials", "branch_id")}
    if not finance:
        values |= {"amort_cost": None, "amort_units": None}
    materials = [{**m, "url": file_url(m["fileId"])} if m["type"] == "file" else m for m in e.training_materials]
    return EquipmentDetail(
        **values,
        id=e.id,
        branch_id=str(e.branch_id),
        options=[{**o, **hidden, "prices": option_prices(o, amort, fx) if prices else None} for o in e.options],
        training_materials=materials,
        status=e.status,
        image_url=file_url(e.image_id),
    )


def row(e: Equipment) -> EquipmentRow:
    keys = ("id", "name", "short_name", "icon", "branch_id", "folder_id", "carrier", "status")
    return EquipmentRow(
        **{k: getattr(e, k) for k in keys}, image_url=file_url(e.image_id), options=[o["name"] for o in e.options]
    )


def machine_names(machines: list[Equipment], branches: list[Branches]) -> dict[uuid.UUID, str]:
    """The same model in two branches: the name of the branch tells them apart."""
    where = {b.id: b.name for b in branches}

    def name(e: Equipment) -> str:
        twin = any(x.name == e.name and x.branch_id != e.branch_id for x in machines)
        return f"{e.name} · {where[e.branch_id]}" if twin else e.name

    return {e.id: name(e) for e in machines}


async def machine_of(db: AsyncSession, id_: uuid.UUID, lock: bool = False) -> Optional[Equipment]:
    q = select(Equipment).where(Equipment.id == id_)
    return (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
