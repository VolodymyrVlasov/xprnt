"""Product Designer: files, designs, fonts and the settings of the editor. Contract and wording — admin-v2 mocks/handlers/designs.ts."""
import uuid
from pathlib import Path
from typing import Any, Iterable, Optional

from fastapi import UploadFile
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from src.models.design import DesignFiles, Designs
from src.models.equipment import StoredFiles
from src.models.module import FilePrograms, PanelSettings
from src.models.user import Users
from src.schemas.design import DesignInput, DesignSettingsInput, own_file
from src.services import modules, pictures, programs
from src.services.access import aware, role_of
from src.services.files import MB, drop_file, file_url, files_by_id, keep_bytes, path_of, save_file
from src.services.staff import bad, conflict, missing

BACKGROUND, HALFTONE = "background", "halftone"
FONT_MB = 20
KEY = "designs"
WRONG_FONT = "Не вдалося прочитати шрифт. Потрібен файл TTF, OTF, WOFF або WOFF2."
# formats of the answer of a program, by its Content-Type
ANSWERS = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf", "image/svg+xml": "svg"}


# ---------------------------------------------------------------- settings

async def saved_settings(db: AsyncSession) -> dict:
    row = await db.get(PanelSettings, KEY)
    return row.value if row else modules.DEFAULT["designs"]


async def settings_view(db: AsyncSession) -> dict:
    """With what the programs for pictures give: their buttons and the first values of the halftone."""
    effects = await modules.working(db, "image")
    dots = await db.get(FilePrograms, HALFTONE)
    v = {x["key"]: x["default"] for x in dots.params} | dots.values
    return {
        **await saved_settings(db),
        "halftone": {
            "shape": v["shape"], "stepMm": v["stepMm"], "angle": v["angle"], "color": "#1f4e46" if v["colors"] == "single" else None,
            "minStepMm": v["minStepMm"], "maxStepMm": 20, "minDotMm": v["minDotMm"],
        },
        "effects": [{"id": p.id, "name": p.name, "params": p.params, "values": p.values} for p in effects],
    }


async def save_settings(db: AsyncSession, b: DesignSettingsInput) -> dict:
    ids = [f.id for f in b.fonts]
    if len(set(ids)) != len(ids):
        raise bad("Шрифт додано двічі")
    if not any(f.id == b.default_font_id and f.enabled for f in b.fonts):
        raise bad("Типовий шрифт має бути ввімкнений")
    if b.low_dpi > b.min_dpi:
        raise bad("Найменша якість більша за добру")
    urls = {f.id: own_file(f.url) for f in b.fonts if f.url}
    known = await files_by_id(db, [u for u in urls.values() if u])
    built_in = {f["id"] for f in modules.DEFAULT[KEY]["fonts"]}
    for f in b.fonts:
        if f.id not in built_in and urls.get(f.id) not in known:
            raise bad(f"Файл шрифту «{f.name}» не знайдено")
    gone = [f for f in (await saved_settings(db))["fonts"] if f["id"] not in ids]
    if gone:
        used = await _fonts_in_use(db)
        for f in gone:
            if f["id"] in used:
                raise conflict(f"Шрифт «{f['name']}» є в збереженому дизайні. Його можна лише вимкнути.")
    row = await db.get(PanelSettings, KEY)
    value = b.model_dump(mode="json", by_alias=True, exclude_none=True)
    if row:
        row.value = value
    else:
        db.add(PanelSettings(key=KEY, value=value))
    await db.commit()
    return await settings_view(db)


async def _fonts_in_use(db: AsyncSession) -> set[str]:
    # rare: only when a font is deleted
    rows = (await db.execute(select(Designs.sides))).scalars()
    return {o["fontId"] for sides in rows for objects in sides.values() for o in objects if o.get("type") == "text" and "fontId" in o}


async def add_font(db: AsyncSession, user: Users, file: UploadFile) -> dict:
    """The font is read and stored; it gets into the editor when the settings are saved."""
    if (file.size or 0) > FONT_MB * MB:
        raise bad(WRONG_FONT)
    row = await save_file(db, file, user.id, FONT_MB)
    try:
        font = await run_in_threadpool(pictures.read_font, path_of(row.id))
    except pictures.Unreadable as e:
        await drop_file(db, row)
        await db.commit()
        raise bad(str(e))
    return {
        "id": str(row.id), "name": font.name, "family": f"xprnt-{row.id}", "weight": font.weight, "styles": font.styles,
        "ukrainian": font.ukrainian, "enabled": font.ukrainian, "url": file_url(row.id),
    }


# ---------------------------------------------------------------- files

def file_out(f: DesignFiles, original: StoredFiles) -> dict:
    return {
        "id": str(f.id), "name": original.name, "size": original.size, "url": file_url(f.preview_id),
        "pxW": f.px_w, "pxH": f.px_h, "wMm": f.w_mm, "hMm": f.h_mm,
    }


async def my_files(db: AsyncSession, user: Users) -> list[dict]:
    q = (
        select(DesignFiles, StoredFiles).join(StoredFiles, StoredFiles.id == DesignFiles.original_id)
        .where(DesignFiles.user_id == user.id, DesignFiles.source_id.is_(None))
        .order_by(DesignFiles.created_at.desc()).limit(60)
    )
    return [file_out(f, s) for f, s in (await db.execute(q)).all()]


async def design_file(db: AsyncSession, file_id: uuid.UUID) -> DesignFiles:
    f = await db.get(DesignFiles, file_id)
    if not f:
        raise missing("Файл не знайдено")
    return f


async def original_of(db: AsyncSession, file_id: uuid.UUID) -> StoredFiles:
    row = await db.get(StoredFiles, (await design_file(db, file_id)).original_id)
    if not row or not path_of(row.id).is_file():
        raise missing("Файл не знайдено")
    return row


def ext_of(name: str) -> str:
    return name.rpartition(".")[2].lower() if "." in name else ""


async def _describe(db: AsyncSession, row: StoredFiles, ext: str, user_id: Optional[uuid.UUID], **values: Any) -> DesignFiles:
    """Reads the stored original and keeps its preview. Raises Unreadable. Without commit."""
    p = await run_in_threadpool(pictures.read_picture, path_of(row.id), ext)
    preview = await keep_bytes(db, f"{Path(row.name).stem}.webp", "image/webp", p.preview)
    await db.flush()
    f = DesignFiles(
        id=uuid.uuid4(), original_id=row.id, preview_id=preview.id, user_id=user_id, format="jpg" if ext == "jpeg" else ext,
        px_w=p.px and p.px[0], px_h=p.px and p.px[1], w_mm=p.mm and round(p.mm[0], 2), h_mm=p.mm and round(p.mm[1], 2),
        facts={"colorModel": p.color, "pages": p.pages, "empty": p.empty, "warnings": p.warnings}, **values,
    )
    db.add(f)
    return f


async def add_file(db: AsyncSession, user: Users, file: UploadFile) -> dict:
    rules = (await saved_settings(db))["files"]
    ext = ext_of(file.filename or "")
    if ext not in rules["formats"]:
        raise bad(f"Формат {ext.upper()} не підтримується. Збережіть файл як PDF.")
    row = await save_file(db, file, user.id, rules["maxMb"])
    try:
        f = await _describe(db, row, ext, user.id)
    except pictures.Unreadable as e:
        await drop_file(db, row)
        await db.commit()
        raise bad(str(e))
    await db.commit()
    return file_out(f, row)


async def check_file(db: AsyncSession, file_id: uuid.UUID) -> dict:
    """What the file itself tells; its resolution depends on the size of the print and is counted by the editor."""
    f = (await design_file(db, file_id)).facts
    warnings = list(f["warnings"])
    ok = True
    if f["empty"]:
        warnings.insert(0, "Порожнє зображення")
        # «Зупиняти порожній файл» of the built-in check; without a check nothing stops
        check = next(iter(await modules.working(db, "preflight")), None)
        ok = not check or not check.values.get("emptyFile", True)
    return {"ok": ok, "colorModel": f["colorModel"], "pages": f["pages"], "warnings": warnings}


# ---------------------------------------------------------------- what modules make of a picture

async def _made_before(db: AsyncSession, source: DesignFiles, made_by: dict) -> Optional[DesignFiles]:
    rows = await db.execute(select(DesignFiles).where(DesignFiles.source_id == source.id).order_by(DesignFiles.created_at.desc()))
    return next((f for f in rows.scalars() if f.made_by == made_by), None)


async def _keep_made(db: AsyncSession, user: Users, source: DesignFiles, made_by: dict, name: str, ext: str, type_: str, data: bytes) -> str:
    row = await keep_bytes(db, name, type_, data)
    await db.flush()
    try:
        f = await _describe(db, row, ext, user.id, source_id=source.id, made_by=made_by)
    except pictures.Unreadable:
        path_of(row.id).unlink(missing_ok=True)
        await db.rollback()
        raise
    await db.commit()
    return file_url(f.preview_id)


def _cut(path: Path) -> Optional[bytes]:
    im, _, _ = pictures.open_raster(path, pictures.CUT_PX)
    im = pictures.cut_background(im)
    return im and pictures.png(im)


async def remove_background(db: AsyncSession, user: Users, file_id: uuid.UUID) -> str:
    """The built-in simple way: a plain background that touches the edges."""
    f = await design_file(db, file_id)
    if f.px_w is None:
        raise bad("Не вдалося відокремити фон")
    made_by = {"module": BACKGROUND, "version": "1.0", "values": {}}
    if old := await _made_before(db, f, made_by):
        return file_url(old.preview_id)
    row = await original_of(db, file_id)
    try:
        data = await run_in_threadpool(_cut, path_of(row.id))
        if data:
            return await _keep_made(db, user, f, made_by, f"{Path(row.name).stem} без фону.png", "png", "image/png", data)
    except pictures.Unreadable:
        pass
    raise bad("Не вдалося відокремити фон")


async def run(db: AsyncSession, user: Users, module_id: str, file_id: uuid.UUID, values: dict) -> str:
    """A program works on the original and gives a new picture."""
    p = await db.get(FilePrograms, module_id)
    if not p or p.place != "image" or not p.enabled:
        raise missing("Модуль не підключено")
    if p.id == BACKGROUND:
        return await remove_background(db, user, file_id)
    cannot = f"«{p.name}» не може обробити цей файл"
    if p.builtin:
        # the dots of the halftone are drawn by the editor
        raise bad(cannot)
    modules.check_values(p, values)
    f = await design_file(db, file_id)
    values = {**p.values, **values}
    made_by = {"module": p.id, "version": p.version, "values": values}
    if old := await _made_before(db, f, made_by):
        return file_url(old.preview_id)
    row = await original_of(db, file_id)
    size = {"pxW": f.px_w, "pxH": f.px_h, "wMm": f.w_mm, "hMm": f.h_mm}
    with programs.folder() as tmp:
        to = Path(tmp) / "answer"
        try:
            type_ = await programs.process(p, path_of(row.id), row.name, values, size, to)
            ext = ANSWERS.get(type_)
            if not ext:
                raise programs.Refused(cannot)
            data = await run_in_threadpool(to.read_bytes)
        except programs.Refused as e:
            raise programs.http_error(e)
        except programs.Silent as e:
            programs.answered(p, False)
            await db.commit()
            raise programs.http_error(e)
    programs.answered(p, True)
    try:
        return await _keep_made(db, user, f, made_by, f"{Path(row.name).stem} {p.name}.{ext}", ext, type_, data)
    except pictures.Unreadable:
        raise bad(cannot)


# ---------------------------------------------------------------- designs

def design_out(d: Designs) -> dict:
    out = {"id": str(d.id), "sides": d.sides, "updatedAt": aware(d.updated_at)}
    return {**out, "edges": d.edges} if d.edges else out


async def get_design(db: AsyncSession, design_id: uuid.UUID) -> dict:
    d = await db.get(Designs, design_id)
    if not d:
        raise missing("Дизайн не знайдено")
    return design_out(d)


async def save_design(db: AsyncSession, user: Users, design_id: uuid.UUID, b: DesignInput) -> dict:
    d = await db.get(Designs, design_id, with_for_update=True)
    if d and d.sold:
        raise conflict("Дизайн уже в замовленні. Відкрийте його ще раз, щоб зробити новий.")
    if d and d.user_id != user.id and role_of(user) != "admin":
        raise conflict("Цей дизайн створив інший користувач")
    if not d:
        d = Designs(id=design_id, user_id=user.id)
        db.add(d)
    d.sides, d.edges = b.sides, b.edges
    await db.commit()
    return design_out(d)


async def hold(db: AsyncSession, configs: Iterable[Optional[dict]]) -> None:
    """The designs of the lines of an order stay as they were sold. An older order may name a design nobody has kept. Without commit."""
    ids = set()
    for c in configs:
        design = ((c or {}).get("values") or {}).get("design")
        try:
            ids.add(uuid.UUID(design["id"]))
        except (TypeError, KeyError, ValueError, AttributeError):
            continue
    if ids:
        await db.execute(update(Designs).where(Designs.id.in_(ids)).values(sold=True, updated_at=Designs.updated_at))
