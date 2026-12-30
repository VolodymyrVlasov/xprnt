"""«Лекала»: the same rules and wording as admin-v2 features/garments/model/template.ts and mocks/handlers/garments.ts."""
import uuid
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.design import GarmentTemplates
from src.models.nomenclature import NomGroups
from src.models.user import Users
from src.schemas.design import GarmentImport, GarmentInput, GarmentOut, GarmentSize, own_file
from src.services.access import aware
from src.services.files import files_by_id
from src.services.staff import bad, conflict, missing

SIZE = "Розмір"
# field, group, label, from, to: millimetres
MEASURES = (
    ("width", "виріб", "ширина", 200, 1000),
    ("length", "виріб", "довжина", 250, 1200),
    ("shoulder", "виріб", "плечі", 180, 900),
    ("neck_width", "горло", "ширина", 80, 400),
    ("neck_depth", "горло", "глибина", 50, 400),
    ("sleeve_length", "рукав", "довжина", 60, 600),
    ("sleeve_width", "рукав", "ширина", 60, 400),
)
FIT_MEASURES = (("waist", "талія", 200, 1000), ("hem", "низ", 200, 1000))


def row_error(r: GarmentSize) -> Optional[str]:
    for key, group, label, low, high in MEASURES:
        if not low <= getattr(r, key) <= high:
            return f"{r.size}, {group}, {label}: від {low} до {high} мм"
    if r.neck_width + 40 > r.shoulder:
        return f"{r.size}: горло ширше за плечі"
    for key, label, low, high in FIT_MEASURES:
        value = getattr(r, key)
        if value is not None and not low <= value <= high:
            return f"{r.size}, {label}: від {low} до {high} мм"
    if r.waist and r.waist > r.width:
        return f"{r.size}: талія ширша за виріб"
    if r.neck_depth > r.length / 2:
        return f"{r.size}: горло глибше за половину виробу"
    return None


def template_error(t: GarmentInput, linked: list[str]) -> Optional[str]:
    if not t.name:
        return "Вкажіть назву"
    if not t.group_id:
        return "Виберіть групу номенклатури"
    if empty := next((k for k in linked if not t.attributes.get(k)), None):
        return f"Заповніть поле «{empty}»"
    if not t.sizes:
        return "Додайте хоча б один розмір"
    if len({r.size for r in t.sizes}) != len(t.sizes):
        return "Розмір додано двічі"
    return next((e for r in t.sizes if (e := row_error(r))), None)


def link_keys(g: NomGroups) -> list[str]:
    """Characteristics that link a template: all of the group except the colour and the size."""
    return [a for a in g.attributes if a != SIZE and a not in g.swatches]


def template_out(t: GarmentTemplates) -> GarmentOut:
    keys = ("id", "name", "attributes", "neck", "fit", "sizes", "photos", "points", "updated_by")
    return GarmentOut(**{k: getattr(t, k) for k in keys}, group_id=str(t.group_id), updated_at=aware(t.updated_at))


async def templates(db: AsyncSession) -> list[GarmentTemplates]:
    return list((await db.execute(select(GarmentTemplates).order_by(GarmentTemplates.created_at, GarmentTemplates.name))).scalars())


async def _group(db: AsyncSession, group_id: str) -> Optional[NomGroups]:
    try:
        return await db.get(NomGroups, uuid.UUID(group_id))
    except ValueError:
        return None


async def _put(db: AsyncSession, user: Users, b: GarmentInput, t: Optional[GarmentTemplates], others: list[GarmentTemplates]) -> GarmentTemplates:
    group = await _group(db, b.group_id)
    keys = link_keys(group) if group else []
    if wrong := template_error(b, keys):
        raise bad(wrong)
    if not group:
        raise bad("Групу номенклатури не знайдено")
    if any(x.name.lower() == b.name.lower() for x in others):
        raise conflict("Лекало з такою назвою вже є")
    # an item must find exactly one template
    twin = next((x for x in others if x.group_id == group.id and all(x.attributes.get(k) == b.attributes.get(k) for k in keys)), None)
    if twin:
        raise conflict(f"Для цієї моделі вже є «{twin.name}»")
    photos = [own_file(p.url) for p in (b.photos or {}).values()]
    if len(await files_by_id(db, photos)) != len(set(photos)):
        raise bad("Фото не завантажено")
    values = b.model_dump(mode="json", by_alias=True, exclude_none=True, exclude_unset=True)
    if not t:
        t = GarmentTemplates(id=uuid.uuid4())
        db.add(t)
    t.name, t.group_id, t.attributes, t.neck, t.fit = b.name, group.id, b.attributes, b.neck, b.fit
    t.sizes, t.photos, t.points = values["sizes"], values.get("photos") or None, values.get("points") or None
    # «О. Прізвище», as in the history of a product
    t.updated_by = f"{user.name[:1]}. {user.lastname}" if user.lastname and user.name else user.name
    return t


async def save(db: AsyncSession, user: Users, b: GarmentInput, template_id: Optional[uuid.UUID] = None) -> GarmentTemplates:
    every = await templates(db)
    t = next((x for x in every if x.id == template_id), None)
    if template_id and not t:
        raise missing("Лекало не знайдено")
    t = await _put(db, user, b, t, [x for x in every if x is not t])
    await db.commit()
    return t


async def import_all(db: AsyncSession, user: Users, b: GarmentImport) -> list[GarmentTemplates]:
    """Everything is saved or nothing; every row is checked against the ones already written."""
    every = await templates(db)
    out = []
    with db.no_autoflush:
        for x in b.items:
            t = next((e for e in every if e.id == x.id), None) if x.id else None
            if x.id and not t:
                raise missing(f"Лекало «{x.template.name}» не знайдено")
            saved = await _put(db, user, x.template, t, [e for e in every if e is not t])
            if not t:
                every.append(saved)
            out.append(saved)
    await db.commit()
    return out


async def remove(db: AsyncSession, template_id: uuid.UUID) -> None:
    t = await db.get(GarmentTemplates, template_id)
    if not t:
        raise missing("Лекало не знайдено")
    await db.delete(t)
    await db.commit()
