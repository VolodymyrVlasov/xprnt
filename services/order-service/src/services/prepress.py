"""«Префлайт» and «Імпозинг» of the order lines: the queue of the worker, the journals, the reports and what a person
may do. Contract and wording — admin-v2 mocks/handlers/prepress.ts, docs/admin-design/specs/41-prepress.md.

A line gets its row when it is sold or its files change (`touch`), or — the layout — when its order is in work. The
worker (`follow_prepress`) fills the rows. The server sets preflight_ok and impose_ok of a line, not the form.
"""
import asyncio
import io
import json
import logging
import time
import uuid
import zipfile
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Iterable, Optional

from fastapi import Request, UploadFile
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from src.models.constructor import ConstructorProducts
from src.models.design import DesignFiles
from src.models.equipment import Equipment, StoredFiles
from src.models.module import FilePrograms, PanelSettings
from src.models.order import OrderItems, Orders
from src.models.prepress import ItemChecks, ItemLayouts
from src.models.user import Users
from src.services import imposition, modules, pictures, preflight, programs
from src.services.access import aware, full_name, roles_of, utcnow
from src.services.files import file_url, keep_bytes, path_of, save_file
from src.services.order_base import find_order, forbidden, log, order_to_write, service_log
from src.services.order_states import stage
from src.services.production import kyiv
from src.services.staff import bad, conflict, missing, scope_of

logger = logging.getLogger(__name__)

PREFLIGHT, IMPOSITION = "Префлайт", "Імпозинг"
ON_UPLOAD = "Під час завантаження макета"
BASE_KEY = "preflightBase"
BASE_NAME = "Базовий профіль"
# for lines that are not in the constructor
BASE_TECH = {
    "bleedMm": 2, "gapMm": 2, "makeready": 2, "rotate": True, "safeMm": 2, "sizeToleranceMm": 1, "minDpi": 300,
    "tacMax": 300, "fonts": "outlinedOrEmbedded", "orientation": "any", "colorModels": ["cmyk", "rgbToCmyk"],
    "formats": ["pdf", "jpg"], "springZoneMm": 10, "rules": [],
}
# a program that did not answer is asked again
RETRY = timedelta(minutes=5)
RANK = {"error": 0, "warn": 1, "ok": 2}
UPLOAD_MB = 200
ANSWER_FILES = 10
# pages of one line the report shows
PAGES = 40


# ---------------------------------------------------------------- what an item is made of

def sources(it: OrderItems) -> list[dict]:
    """The stored files of a line: by the sides of its design, or those uploaded in the calculator."""
    files, config = it.files or {}, it.config or {}
    named = [f for f in files.get("layouts") or [] if f.get("id")]
    found = [{"id": str(f["id"]), "name": f.get("original") or f.get("name") or "", "label": f.get("label") or ""} for f in named]
    if not found:
        found = [{"id": str(f["id"]), "name": f.get("name") or "", "label": ""} for f in config.get("files") or [] if f.get("id")]
    if not found and (url := files.get("layoutUrl")):
        found = [{"id": str(url).rsplit("/", 1)[-1], "name": files.get("layout") or "", "label": ""}]
    return found


def _design(it: OrderItems) -> Optional[dict]:
    return ((it.config or {}).get("values") or {}).get("design")


def _editor_dpi(it: OrderItems, file_id: str) -> Optional[float]:
    for layout in (_design(it) or {}).get("layouts") or []:
        for f in layout.get("files") or []:
            if f.get("id") == file_id and f.get("dpi"):
                return float(f["dpi"])
    return None


def item_size(it: OrderItems) -> Optional[tuple[float, float]]:
    """Without bleed. None — not one size: a booklet, goods, a line without the calculator."""
    parts = imposition.parts_of(it.config)
    if len(parts) > 1:
        return None
    size = ((it.config or {}).get("values") or {}).get("size") or {}
    if size.get("diameter"):
        return size["diameter"], size["diameter"]
    if size.get("width") and size.get("height"):
        return size["width"], size["height"]
    return (parts[0]["itemW"], parts[0]["itemH"]) if parts else None


def check_key(it: OrderItems) -> str:
    return json.dumps([[f["id"] for f in sources(it)], item_size(it)])


def layout_key(it: OrderItems) -> str:
    plans = [[p.get(k) for k in ("sheetW", "sheetH", "itemW", "itemH", "bleed", "gap", "sheets")] for p in imposition.parts_of(it.config)]
    return json.dumps([it.qty, plans, [f["id"] for f in sources(it)]])


def keys_of(items: Iterable[OrderItems]) -> dict[uuid.UUID, tuple[str, str]]:
    """Taken before the lines are changed, for `touch`."""
    return {i.id: (check_key(i), layout_key(i)) for i in items}


async def touch(db: AsyncSession, o: Orders, before: Optional[dict] = None) -> None:
    """The lines that are new or have other files go to the check; their layout is made again. Without commit."""
    before = before or {}
    for it in o.items:
        had = before.get(it.id)
        layout = await db.get(ItemLayouts, it.id)
        if layout and had and had[1] != layout_key(it):
            await db.delete(layout)
            it.impose_ok = False
        row = await db.get(ItemChecks, it.id)
        key = check_key(it)
        if not sources(it):
            if row:
                await db.delete(row)
        elif not had or had[0] != key:
            if not row:
                row = ItemChecks(item_id=it.id)
                db.add(row)
            row.key, row.pending, row.approved, row.retry_at, row.started_by = key, True, None, None, ON_UPLOAD
            row.state = None


# ---------------------------------------------------------------- profiles

async def base_tech(db: AsyncSession) -> dict:
    row = await db.get(PanelSettings, BASE_KEY)
    return row.value if row else BASE_TECH


async def save_base(db: AsyncSession, tech: dict) -> dict:
    row = await db.get(PanelSettings, BASE_KEY)
    if row:
        row.value = tech
    else:
        db.add(PanelSettings(key=BASE_KEY, value=tech))
    await db.commit()
    return tech


async def profiles(db: AsyncSession) -> list[dict]:
    rows = (await db.execute(select(ConstructorProducts).order_by(ConstructorProducts.name_key))).scalars()
    return [{"productId": None, "name": BASE_NAME, "tech": await base_tech(db)}] + [
        {"productId": str(p.id), "name": p.name, "tech": p.tech} for p in rows
    ]


async def _profile(db: AsyncSession, it: OrderItems) -> tuple[str, dict]:
    try:
        p = await db.get(ConstructorProducts, uuid.UUID(it.product_id or ""))
    except ValueError:
        p = None
    return (p.name, p.tech) if p else (BASE_NAME, await base_tech(db))


async def _program(db: AsyncSession, place: str) -> Optional[FilePrograms]:
    return next(iter(await modules.working(db, place)), None)


async def _stored(db: AsyncSession, file_id: str) -> Optional[StoredFiles]:
    try:
        key = uuid.UUID(file_id)
    except ValueError:
        return None
    # a picture of the editor has an id of its own, its original is the stored file
    design = await db.get(DesignFiles, key)
    row = await db.get(StoredFiles, design.original_id if design else key)
    return row if row and path_of(row.id).is_file() else None


# ---------------------------------------------------------------- lines

async def _line_of(db: AsyncSession, item_id: uuid.UUID) -> tuple[Optional[Orders], Optional[OrderItems]]:
    it = await db.get(OrderItems, item_id)
    if not it:
        return None, None
    o = await db.get(Orders, it.order_id)
    return o, next((x for x in o.items if x.id == item_id), None)


def ref_of(o: Orders, it: OrderItems) -> str:
    return f"{o.number}-{it.position + 1}"


def is_open(o: Orders) -> bool:
    """Prepress may still change the line."""
    return 0 <= stage(o.status) < stage("printing")


def broken(row: Optional[ItemChecks]) -> bool:
    """An error nobody has solved."""
    return bool(row and row.state == "error" and not row.approved)


async def unsolved(db: AsyncSession, where: Any = None) -> list[tuple[Orders, OrderItems, ItemChecks]]:
    """Lines of open orders whose layout has an error nobody has solved, the newest first."""
    q = (
        select(Orders, OrderItems, ItemChecks).join(OrderItems, OrderItems.order_id == Orders.id)
        .join(ItemChecks, ItemChecks.item_id == OrderItems.id).where(ItemChecks.state == "error").order_by(ItemChecks.at.desc())
    )
    if where is not None:
        q = q.where(where)
    return [(o, it, row) for o, it, row in (await db.execute(q)).tuples() if broken(row) and is_open(o)]


# ---------------------------------------------------------------- the check

async def _check_files(db: AsyncSession, it: OrderItems, program: FilePrograms, tech: dict) -> tuple[list[dict], list[str]]:
    found, notes = [], []
    files = sources(it)
    size = item_size(it)
    for f in files:
        row = await _stored(db, f["id"])
        name = f["name"] or (row.name if row else "")
        if not row:
            checks = [preflight.check("Файл", "збережений на сервері", "не знайдено", "error")]
        elif program.builtin:
            checks = await preflight.built_in(
                path_of(row.id), row.name, tech, program.values, size, _editor_dpi(it, f["id"]), bool(_design(it)),
            )
        else:
            context = {"tech": tech, "wMm": size and size[0], "hMm": size and size[1], "qty": it.qty}
            try:
                checks, said = await preflight.by_program(program, path_of(row.id), row.name, context)
                notes += said
            except programs.Refused as e:
                checks = [preflight.check("Файл", "програма може його перевірити", str(e), "error")]
        side = f["label"] or name
        found += [{**c, "name": f"{side} · {c['name']}"} for c in checks] if len(files) > 1 else checks
    if program.builtin:
        notes.append(preflight.NOT_READ)
    return found, notes


async def run_check(db: AsyncSession, item_id: uuid.UUID, by: Optional[str] = None) -> None:
    """Does nothing while the module is switched off: the row waits. Commits."""
    row = await db.get(ItemChecks, item_id)
    o, it = await _line_of(db, item_id)
    program = await _program(db, "preflight")
    if not row or not it or not program:
        return
    name, tech = await _profile(db, it)
    key, started = check_key(it), time.monotonic()
    silent = None
    try:
        checks, notes = await _check_files(db, it, program, tech)
    except programs.Silent as e:
        silent = str(e)
        checks, notes = [preflight.check("Перевірка", "відповідь програми", silent, "error")], [silent]
    # the line may have changed while a program was working
    await db.refresh(row)
    await db.refresh(o)
    o, it = await _line_of(db, item_id)
    if not it or check_key(it) != key:
        return
    was = broken(row)
    checks.sort(key=lambda c: RANK[c["status"]])
    row.key, row.pending, row.approved = key, False, None
    row.state = checks[0]["status"] if checks else "ok"
    row.checks, row.profile = checks, name
    row.file = ", ".join(f["name"] for f in sources(it) if f["name"]) or (it.files or {}).get("layout") or ""
    row.duration_ms, row.at = round((time.monotonic() - started) * 1000), utcnow()
    row.started_by = by or row.started_by or ON_UPLOAD
    row.log = ["Відкрито файл", f"Профіль: {name}", *[f"{c['name']}: {c['actual']}" for c in checks], *notes, "Готово"]
    row.retry_at = utcnow() + RETRY if silent else None
    if not program.builtin:
        programs.answered(program, not silent)
    it.preflight_ok = not broken(row)
    if broken(row):
        it.impose_ok = False
        if not was:
            first = f"{checks[0]['name']}: {checks[0]['actual']}"
            service_log(db, o, PREFLIGHT, "production", f"Виріб {it.position + 1}: помилка макета · {first}", link=f"/preflight/{ref_of(o, it)}")
    if layout := await db.get(ItemLayouts, item_id):
        layout.pending = True
    await db.commit()


# ---------------------------------------------------------------- the layout

def _machine_id(it: OrderItems) -> Optional[str]:
    steps = (it.work or {}).get("steps") or []
    return next((s["op"][3:].split("/")[0] for s in steps if s.get("op", "").startswith("eq:")), None)


async def _machines(db: AsyncSession) -> dict[str, str]:
    return {str(i): n for i, n in (await db.execute(select(Equipment.id, Equipment.name))).all()}


def _file_base(o: Orders, it: OrderItems, sheets: int) -> str:
    word = it.name.split(",")[0].split(" ")[0]
    return f"{o.number}_{it.position + 1} - {word} ({it.qty} {it.unit}) - {sheets} арк".replace("/", "-")


async def _by_program(db: AsyncSession, o: Orders, it: OrderItems, program: FilePrograms, layout: dict, params: dict) -> list[dict]:
    """POST /process → the PDF of the imposition, or a ZIP with it and the cutting file. Raises Refused or Silent."""
    f = sources(it)[0]
    row = await _stored(db, f["id"])
    if not row:
        raise programs.Refused("Файл макета не знайдено на сервері")
    base = _file_base(o, it, layout["sheets"])
    context = {"layout": layout, "params": params, "qty": it.qty, "item": it.name}
    with programs.folder() as tmp:
        to = Path(tmp) / "answer"
        type_ = await programs.process(program, path_of(row.id), row.name, program.values, context, to)
        data = await run_in_threadpool(to.read_bytes)
    wrong = programs.Refused(f"«{program.name}» відповіла не за правилами")
    if type_ == "application/pdf":
        stored = await keep_bytes(db, f"{base}.pdf", type_, data)
        return [{"label": "Спуск", "name": stored.name, "id": str(stored.id)}]
    if type_ != "application/zip":
        raise wrong
    out = []
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            entries = [e for e in z.infolist() if not e.is_dir()]
            if not entries or len(entries) > ANSWER_FILES or sum(e.file_size for e in entries) > programs.ANSWER_MB * 1024 * 1024:
                raise wrong
            for e in entries:
                ext = e.filename.rpartition(".")[2].lower()[:8]
                pdf = ext == "pdf"
                stored = await keep_bytes(db, f"{base}.{ext}", "application/pdf" if pdf else "application/octet-stream", z.read(e))
                out.append({"label": "Спуск" if pdf else "Файл порізки", "name": stored.name, "id": str(stored.id)})
    except zipfile.BadZipFile:
        raise wrong
    return out


async def run_layout(db: AsyncSession, item_id: uuid.UUID, by: Optional[str] = None) -> None:
    """Does nothing while the module is switched off, and while the layout of the client has an error. Commits."""
    row = await db.get(ItemLayouts, item_id)
    o, it = await _line_of(db, item_id)
    program = await _program(db, "imposition")
    parts = imposition.parts_of(it.config) if it else []
    if not row or not parts or not program:
        return
    check = await db.get(ItemChecks, item_id)
    if broken(check) or (not program.builtin and not sources(it)):
        row.pending, it.impose_ok = False, False
        await db.commit()
        return
    _, tech = await _profile(db, it)
    params = row.params or imposition.defaults(imposition.main_part(parts), tech)
    layout = imposition.layout_of(it.config, it.qty, tech, params)
    key = layout_key(it)
    files, problem, silent = [], None, False
    if not layout:
        problem = "не вміщується на аркуш"
    elif not program.builtin:
        try:
            files = await _by_program(db, o, it, program, layout, params)
        except programs.Refused as e:
            problem = str(e)
        except programs.Silent as e:
            problem, silent = str(e), True
        programs.answered(program, not silent)
    await db.refresh(row)
    await db.refresh(o)
    o, it = await _line_of(db, item_id)
    if not it or layout_key(it) != key:
        await db.commit()
        return
    ready = problem is None
    row.key, row.pending = key, False
    row.state, row.problem = ("ready" if ready else "error"), problem
    row.layout, row.files = (layout if ready else None), files
    row.retry_at = utcnow() + RETRY if silent else None
    if by:
        row.done = {"by": by, "at": utcnow().isoformat()}
    if ready:
        p = layout
        row.log = [
            f"Виріб {p['item_size']['w']:g} × {p['item_size']['h']:g} мм, вильоти {p['bleed']:g} мм, відступ {p['gap']:g} мм",
            f"Розкладка {p['layout']['cols']} × {p['layout']['rows']} = {p['per_sheet']} шт на аркуш",
            f"Тираж {it.qty} → {p['sheets'] - p['overs']} арк. + запас {p['overs']}",
            *(["У виробі кілька частин: схема показує найбільшу, аркуші пораховано разом"] if len(parts) > 1 else []),
            *([f"{f['label']}: {f['name']}" for f in files] or ["Файли спуску й порізки дає підключена програма"]),
        ]
    else:
        row.log = [problem]
        service_log(db, o, IMPOSITION, "production", f"Виріб {it.position + 1}: спуск не створено · {problem}")
    it.impose_ok = ready
    sheet_file = next((f["name"] for f in files if f["label"] == "Спуск"), None)
    it.files = {**(it.files or {}), "imposition": sheet_file}
    await db.commit()


async def _queue_layouts(db: AsyncSession) -> None:
    """The system lays out the lines as soon as their order is in work. Without commit."""
    if not await _program(db, "imposition"):
        return
    for o in (await db.execute(select(Orders).where(Orders.status == "execution"))).scalars():
        for it in o.items:
            if not imposition.parts_of(it.config):
                continue
            row, key = await db.get(ItemLayouts, it.id), layout_key(it)
            if not row:
                db.add(ItemLayouts(item_id=it.id, key=key, pending=True, files=[], log=[]))
            elif row.key != key:
                row.key, row.pending, row.params, it.impose_ok = key, True, None, False


# ---------------------------------------------------------------- the worker

async def run_once(sessions: Any) -> None:
    async with sessions() as db:
        await _queue_layouts(db)
        await db.commit()
    for model, run in ((ItemChecks, run_check), (ItemLayouts, run_layout)):
        async with sessions() as db:
            due = or_(model.pending & model.retry_at.is_(None), model.retry_at <= utcnow())
            q = (
                select(model.item_id).join(OrderItems, OrderItems.id == model.item_id).join(Orders, Orders.id == OrderItems.order_id)
                .where(due, Orders.status.not_in(("canceled", "refunded", "printing", "printed", "postprinting", "done", "waiting_delivery", "shipped", "successful")))
                .order_by(model.updated_at).limit(20)
            )
            ids = list((await db.execute(q)).scalars())
        for item_id in ids:
            try:
                async with sessions() as db:
                    await run(db, item_id)
            except Exception:  # one file must not stop the rest
                logger.exception("%s of an order line failed", model.__tablename__)
                async with sessions() as db:
                    if row := await db.get(model, item_id):
                        row.retry_at = utcnow() + RETRY
                        await db.commit()


async def follow_prepress(sessions: Any, every: float = 3) -> None:
    while True:
        try:
            await run_once(sessions)
        except Exception as e:
            logger.warning("prepress: %s", type(e).__name__)
        await asyncio.sleep(every)


# ---------------------------------------------------------------- what stops printing

async def unprepared(db: AsyncSession, orders: Iterable[Orders]) -> dict[uuid.UUID, str]:
    """Why an order is not ready to be printed; the admin may go on. Lines without rows are asked about the layout only."""
    orders = [o for o in orders if stage(o.status) < stage("printing")]
    ids = [i.id for o in orders for i in o.items]
    if not ids:
        return {}
    checks = {r.item_id: r for r in (await db.execute(select(ItemChecks).where(ItemChecks.item_id.in_(ids)))).scalars()}
    layouts = {r.item_id: r for r in (await db.execute(select(ItemLayouts).where(ItemLayouts.item_id.in_(ids)))).scalars()}
    program = await _program(db, "imposition")
    out = {}
    for o in orders:
        for it in o.items:
            if broken(checks.get(it.id)):
                out[o.id] = f"Помилка префлайту: виріб {it.position + 1}"
                break
            if not program or not imposition.parts_of(it.config):
                continue
            row = layouts.get(it.id)
            # the built-in layout is only counted: a row still waited for stops nothing
            waits = (not row or row.state is None) and not program.builtin
            if waits or (row and row.state == "error"):
                out[o.id] = "Немає спуску для всіх виробів"
    return out


# ---------------------------------------------------------------- journals

def _head(o: Orders, it: OrderItems) -> dict:
    return {
        "id": ref_of(o, it), "order": o.number, "client": o.payer_name or o.contact_name, "item": it.name,
        "qty": it.qty, "unit": it.unit,
    }


def preflight_row(o: Orders, it: OrderItems, r: ItemChecks) -> dict:
    return {
        **_head(o, it), "file": r.file, "profile": r.profile, "checkedAt": aware(r.at),
        "state": "approved" if r.approved else r.state,
        "issues": [c for c in r.checks if c["status"] != "ok"], "approved": r.approved, "open": is_open(o),
    }


def imposition_row(o: Orders, it: OrderItems, r: Optional[ItemLayouts], check: Optional[ItemChecks], machines: dict, builtin: bool) -> dict:
    parts = imposition.parts_of(it.config)
    main = imposition.main_part(parts)
    sheets = imposition.sheets_of(main)
    wanted = r.params["sheetId"] if r and r.params else None
    sheet = next((s for s in sheets if s["id"] == wanted), None) or next(
        s for s in sheets if {s["w"], s["h"]} == {main["sheetW"], main["sheetH"]}
    )
    if broken(check):
        state, problem = "waiting", "помилка префлайту"
    elif not builtin and not sources(it):
        state, problem = "waiting", "немає макета"
    elif not r or r.state is None:
        state, problem = "waiting", "ще розкладається"
    else:
        state, problem = r.state, r.problem
    return {
        **_head(o, it), "deadline": o.finish_at and aware(o.finish_at), "machine": machines.get(_machine_id(it) or "", "—"),
        "sheet": sheet, "state": state, "problem": problem, "layout": r.layout if r and state == "ready" else None, "open": is_open(o),
    }


async def _all_checks(db: AsyncSession, scope: list[str]) -> list[dict]:
    q = (
        select(ItemChecks, Orders).join(OrderItems, OrderItems.id == ItemChecks.item_id).join(Orders, Orders.id == OrderItems.order_id)
        .where(ItemChecks.state.is_not(None)).order_by(ItemChecks.at.desc())
    )
    out = []
    for r, o in (await db.execute(q)).all():
        if str(o.production_branch_id) in scope and stage(o.status) >= 0:
            it = next(i for i in o.items if i.id == r.item_id)
            out.append(preflight_row(o, it, r))
    return out


async def _all_layouts(db: AsyncSession, scope: list[str]) -> list[dict]:
    q = (
        select(ItemLayouts, ItemChecks, Orders).join(OrderItems, OrderItems.id == ItemLayouts.item_id)
        .join(Orders, Orders.id == OrderItems.order_id).outerjoin(ItemChecks, ItemChecks.item_id == ItemLayouts.item_id)
    )
    machines, program = await _machines(db), await _program(db, "imposition")
    out = []
    for r, check, o in (await db.execute(q)).all():
        if str(o.production_branch_id) not in scope or stage(o.status) < stage("execution"):
            continue
        it = next(i for i in o.items if i.id == r.item_id)
        if imposition.parts_of(it.config):
            row = imposition_row(o, it, r, check, machines, not program or program.builtin)
            out.append({**row, "queued": o.status == "execution"})
    out.sort(key=lambda x: (not (x["queued"] and x["state"] != "ready"), x["deadline"] is None, str(x["deadline"]), x["id"]))
    return out


def _words(q: str, row: dict, more: str = "") -> bool:
    return not q or q in f"{row['order']} {row['client']} {row['item']} {more}".lower()


def _wanted(values: Optional[str], v: str) -> bool:
    return values is None or v in values.split(",")


def _in_days(at: Optional[datetime], from_: Optional[date], to: Optional[date]) -> bool:
    if not from_ and not to:
        return True
    if not at:
        return False
    day = kyiv(at).date()
    return (not from_ or day >= from_) and (not to or day <= to)


def _page(rows: list, cursor: int, limit: int) -> dict:
    end = cursor + limit
    return {"total": len(rows), "items": rows[cursor:end], "next_cursor": str(end) if end < len(rows) else None}


def _counts(rows: list[dict]) -> dict:
    return {
        "errors": sum(r["state"] == "error" for r in rows),
        "warnings": sum(r["state"] == "warn" and r["open"] for r in rows),
    }


async def preflight_journal(db: AsyncSession, user: Users, request: Request, tab: str, q: str, from_, to, names, results, cursor: int, limit: int) -> dict:
    rows = await _all_checks(db, await scope_of(db, user, request))
    in_tab = [r for r in rows if (r["state"] == "error" if tab == "errors" else r["state"] == "warn" and r["open"] if tab == "warnings" else True)]
    q = q.strip().lower()
    found = [
        r for r in in_tab
        if _words(q, r, r["file"]) and _wanted(names, r["profile"]) and _wanted(results, r["state"]) and _in_days(r["checkedAt"], from_, to)
    ]
    used = sorted({r["profile"] for r in rows}, key=str.lower)
    return {
        **_page(found, cursor, limit), "counts": _counts(rows),
        "profiles": [{"name": n, "count": sum(r["profile"] == n for r in in_tab)} for n in used],
    }


async def error_count(db: AsyncSession, user: Users, request: Request) -> int:
    """The counter of the menu."""
    return _counts(await _all_checks(db, await scope_of(db, user, request)))["errors"]


async def imposition_journal(db: AsyncSession, user: Users, request: Request, tab: str, q: str, from_, to, sheets, machines, states, cursor: int, limit: int) -> dict:
    rows = await _all_layouts(db, await scope_of(db, user, request))
    queue = [r for r in rows if r["queued"]]
    attention = [r for r in queue if r["state"] != "ready"]
    in_tab = queue if tab == "queue" else attention if tab == "attention" else rows
    q = q.strip().lower()
    found = [
        r for r in in_tab
        if _words(q, r) and _wanted(sheets, r["sheet"]["id"]) and _wanted(machines, r["machine"]) and _wanted(states, r["state"])
        and _in_days(r["deadline"], from_, to)
    ]
    formats = {s["id"]: s for s in [*imposition.SHEETS, *(r["sheet"] for r in rows)]}
    return {
        **_page(found, cursor, limit), "counts": {"queue": len(queue), "attention": len(attention)},
        "machines": sorted({r["machine"] for r in rows}), "sheets": list(formats.values()),
    }


# ---------------------------------------------------------------- reports

def _split(ref: str) -> tuple[str, int]:
    number, _, n = ref.rpartition("-")
    if not number or not n.isdigit() or int(n) < 1:
        raise missing("Виріб не знайдено")
    return number, int(n) - 1


def _item_at(o: Orders, position: int) -> OrderItems:
    it = next((i for i in o.items if i.position == position), None)
    if not it:
        raise missing("Виріб не знайдено")
    return it


async def _find(db: AsyncSession, ref: str) -> tuple[Orders, OrderItems]:
    number, position = _split(ref)
    o = await find_order(db, number)
    return o, _item_at(o, position)


def _problems(checks: list[dict], side: Optional[str]) -> list[dict]:
    """The checks of one file that did not pass. `side` — how its checks are named when the line has several files."""
    prefix = f"{side} · " if side else ""
    return [{**c, "name": c["name"][len(prefix):]} for c in checks if c["status"] != "ok" and c["name"].startswith(prefix)]


def _page_sizes(path: Path, ext: str, most: int) -> list[Optional[tuple[float, float]]]:
    """A page for each picture; none for a PDF that does not open. A picture has no size of its own."""
    if ext != "pdf":
        return [None]
    try:
        return list(pictures.pdf_sizes(path, most))
    except pictures.Unreadable:
        return [None]


async def _pages(db: AsyncSession, it: OrderItems, checks: list[dict]) -> tuple[list[dict], list[dict]]:
    """The uploaded files of a line and their pages for the preview. The checks are about the first page of a file."""
    found = sources(it)
    files, pages = [], []
    for f in found:
        row = await _stored(db, f["id"])
        name = f["name"] or (row.name if row else "")
        files.append({"name": name, "url": file_url(row.id) if row else None})
        if not row or len(pages) >= PAGES:
            continue
        ext = row.name.rpartition(".")[2].lower()
        shown = ext in pictures.FORMATS
        sizes = await run_in_threadpool(_page_sizes, path_of(row.id), ext, PAGES - len(pages)) if shown else [None]
        problems = _problems(checks, (f["label"] or name) if len(found) > 1 else None)
        for n, mm in enumerate(sizes, 1):
            title = f["label"] or name
            pages.append({
                "label": f"{title}, с. {n}" if len(sizes) > 1 else title,
                "preview": f"{file_url(row.id)}/pages/{n}" if shown else None,
                "mm": {"w": round(mm[0], 1), "h": round(mm[1], 1)} if mm else None,
                "problems": problems if n == 1 else [],
            })
    return files, pages


def _frame(it: OrderItems, tech: dict) -> Optional[dict]:
    """Where the cut and the safe zone go. None — the size of the print is not that of the file."""
    size = None if _design(it) else item_size(it)
    return {"w": size[0], "h": size[1], "bleed": tech.get("bleedMm", 0), "safe": tech.get("safeMm", 0)} if size else None


async def preflight_report(db: AsyncSession, ref: str) -> dict:
    o, it = await _find(db, ref)
    r = await db.get(ItemChecks, it.id)
    if not r or r.state is None:
        raise missing("Звіт не знайдено")
    row = preflight_row(o, it, r)
    files, pages = await _pages(db, it, r.checks)
    _, tech = await _profile(db, it)
    return {
        **{k: row[k] for k in ("id", "order", "client", "item", "qty", "unit", "file", "profile", "approved", "open")},
        "files": files, "pages": pages, "frame": _frame(it, tech),
        "started_by": r.started_by, "started_at": aware(r.at), "duration_ms": r.duration_ms, "result": row["state"],
        "checks": r.checks, "log": r.log,
    }


async def imposition_report(db: AsyncSession, ref: str) -> dict:
    o, it = await _find(db, ref)
    r = await db.get(ItemLayouts, it.id)
    if not r or r.state != "ready" or broken(await db.get(ItemChecks, it.id)):
        raise missing("Спуск ще не створено")
    key = str(((it.config or {}).get("values") or {}).get("printKey") or "")
    return {
        **r.layout, "id": ref_of(o, it), "order": o.number, "item": it.name, "qty": it.qty,
        "machine": (await _machines(db)).get(_machine_id(it) or "", "—"), "duplex": "4+4" in key or "1+1" in key or "4+1" in key,
        "done": r.done, "open": is_open(o),
        "files": [{"label": f["label"], "name": f["name"], "url": file_url(f["id"])} for f in r.files],
        "log": r.log,
    }


async def setup(db: AsyncSession, ref: str) -> dict:
    o, it = await _find(db, ref)
    parts = imposition.parts_of(it.config)
    if not parts:
        raise missing("Виріб не знайдено")
    r = await db.get(ItemLayouts, it.id)
    program = await _program(db, "imposition")
    _, tech = await _profile(db, it)
    main = imposition.main_part(parts)
    base = imposition.defaults(main, tech)
    row = imposition_row(o, it, r, await db.get(ItemChecks, it.id), await _machines(db), not program or program.builtin)
    return {
        "row": row, "params": (r and r.params) or base, "defaults": base, "sheets": imposition.sheets_of(main),
        "calcSheets": imposition.calc_sheets(it.config),
    }


async def preview(db: AsyncSession, ref: str, params: dict) -> dict:
    _, it = await _find(db, ref)
    _, tech = await _profile(db, it)
    return {"layout": imposition.layout_of(it.config, it.qty, tech, params)}


# ---------------------------------------------------------------- what a person does

async def _writable(db: AsyncSession, user: Users, ref: str) -> tuple[Orders, OrderItems]:
    if not {"prepress", "admin"} & {*roles_of(user)}:
        raise forbidden("Недостатньо прав")
    number, position = _split(ref)
    o = await order_to_write(db, user, number)
    if not is_open(o):
        raise conflict("Замовлення вже друкується")
    return o, _item_at(o, position)


async def _queued_check(db: AsyncSession, it: OrderItems) -> ItemChecks:
    if not await _program(db, "preflight"):
        raise conflict("Модуль перевірки файлів вимкнено")
    row = await db.get(ItemChecks, it.id)
    if not row:
        row = ItemChecks(item_id=it.id, checks=[], log=[])
        db.add(row)
    row.key, row.pending, row.approved, row.retry_at = check_key(it), True, None, None
    return row


async def _checked_row(db: AsyncSession, item_id: uuid.UUID) -> dict:
    o, it = await _line_of(db, item_id)
    r = await db.get(ItemChecks, item_id)
    return preflight_row(o, it, r)


async def check_again(db: AsyncSession, user: Users, ref: str) -> dict:
    o, it = await _writable(db, user, ref)
    if not sources(it):
        raise conflict("У виробу немає файлу макета")
    await _queued_check(db, it)
    log(db, o, user, "production", f"Префлайт повторено · виріб {it.position + 1}", link=f"/preflight/{ref_of(o, it)}")
    await db.commit()
    await run_check(db, it.id, full_name(user))
    return await _checked_row(db, it.id)


async def approve(db: AsyncSession, user: Users, ref: str, reason: str) -> dict:
    o, it = await _writable(db, user, ref)
    row = await db.get(ItemChecks, it.id)
    if not row or row.state != "error" or row.approved:
        raise conflict("У макеті немає помилок")
    reason = reason.strip()
    if len(reason) < 5:
        raise bad("Вкажіть причину (від 5 символів)")
    row.approved = {"by": full_name(user), "at": utcnow().isoformat(), "reason": reason}
    row.retry_at, row.pending = None, False
    it.preflight_ok = True
    if layout := await db.get(ItemLayouts, it.id):
        layout.pending = True
    log(db, o, user, "production", f"Макет погоджено попри помилку · виріб {it.position + 1} · {reason}", link=f"/preflight/{ref_of(o, it)}")
    await db.commit()
    return preflight_row(o, it, row)


async def replace_file(db: AsyncSession, user: Users, ref: str, file: UploadFile) -> dict:
    """The new file takes the place of the first one with an error, the old one stays in the history."""
    o, it = await _writable(db, user, ref)
    if _design(it):
        raise conflict("Макет зроблено в редакторі дизайну: змініть його у виробі замовлення")
    if not await _program(db, "preflight"):
        raise conflict("Модуль перевірки файлів вимкнено")
    old = (it.files or {}).get("layout")
    stored = await save_file(db, file, user.id, UPLOAD_MB)
    # the file is saved with a commit of its own: the order is locked again
    o, it = await _writable(db, user, ref)
    config = dict(it.config or {})
    kept = [f for f in config.get("files") or [] if f.get("id")]
    row = await db.get(ItemChecks, it.id)
    names = [f.get("name") or "" for f in kept]
    at = next((i for i, n in enumerate(names) if row and any(c["status"] == "error" and c["name"].startswith(f"{n} · ") for c in row.checks)), 0)
    new = {"id": str(stored.id), "name": stored.name, "size": stored.size, "url": file_url(stored.id), "preflight": None}
    kept[at:at + 1] = [new]
    it.config = {**config, "files": kept}
    it.files = {**{k: v for k, v in (it.files or {}).items() if k != "layouts"}, "layout": kept[0]["name"], "layoutUrl": kept[0].get("url") or file_url(kept[0]["id"]), "imposition": None}
    it.layout_ok, it.impose_ok = True, False
    if layout := await db.get(ItemLayouts, it.id):
        layout.pending, layout.state, layout.layout, layout.files = True, None, None, []
    await _queued_check(db, it)
    log(db, o, user, "production", f"Макет замінено · виріб {it.position + 1} · {old or '—'} → {stored.name}", link=f"/preflight/{ref_of(o, it)}")
    await db.commit()
    await run_check(db, it.id, full_name(user))
    return await _checked_row(db, it.id)


async def _laid_row(db: AsyncSession, item_id: uuid.UUID) -> dict:
    o, it = await _line_of(db, item_id)
    program = await _program(db, "imposition")
    return imposition_row(
        o, it, await db.get(ItemLayouts, item_id), await db.get(ItemChecks, item_id), await _machines(db),
        not program or program.builtin,
    )


async def _relay(db: AsyncSession, it: OrderItems) -> ItemLayouts:
    if not await _program(db, "imposition"):
        raise conflict("Модуль імпозингу вимкнено")
    if not imposition.parts_of(it.config):
        raise missing("Виріб не друкується на аркуші")
    if broken(await db.get(ItemChecks, it.id)):
        raise conflict("Спершу вирішіть помилку макета")
    row = await db.get(ItemLayouts, it.id)
    if not row:
        row = ItemLayouts(item_id=it.id, files=[], log=[])
        db.add(row)
    row.key, row.pending, row.retry_at = layout_key(it), True, None
    return row


async def set_params(db: AsyncSession, user: Users, ref: str, params: dict) -> dict:
    o, it = await _writable(db, user, ref)
    row = await _relay(db, it)
    _, tech = await _profile(db, it)
    if not imposition.layout_of(it.config, it.qty, tech, params):
        raise bad("Не вміщується на аркуш")
    base = imposition.defaults(imposition.main_part(imposition.parts_of(it.config)), tech)
    row.params = None if params == base else params
    log(db, o, user, "production", f"Змінено розкладку · виріб {it.position + 1}", link=f"/imposition/{ref_of(o, it)}")
    await db.commit()
    await run_layout(db, it.id, full_name(user))
    return await _laid_row(db, it.id)


async def run_again(db: AsyncSession, user: Users, ref: str) -> dict:
    o, it = await _writable(db, user, ref)
    await _relay(db, it)
    log(db, o, user, "production", f"Імпозинг повторено · виріб {it.position + 1}", link=f"/imposition/{ref_of(o, it)}")
    await db.commit()
    await run_layout(db, it.id, full_name(user))
    return await _laid_row(db, it.id)
