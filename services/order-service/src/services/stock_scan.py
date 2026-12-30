"""«Розпізнати документ» (Stock-Scan*): what the model has read fills a draft of a receipt, never more."""
import uuid
from typing import Any, Optional

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.stock import StockAliases, StockDocs
from src.models.user import Users
from src.services import invoice_reader, modules
from src.services.files import file_url, save_file
from src.services.invoice_reader import Reading, ScanPage
from src.services.office import suppliers
from src.services.staff import bad, conflict, today
from src.services.stock import Shelves, key_of, lock, new_doc, packs, shelves
from src.services.stock_docs import receipt_summary
from src.services.stock_model import alias_text, from_scan, vat_factor

FILE_MB = 20
FILES = 10


async def scan(db: AsyncSession, user: Users, files: list[UploadFile], branch_id: uuid.UUID) -> StockDocs:
    if "ai.invoices" not in await modules.active(db):
        raise conflict("Розпізнавання документів вимкнено")
    if not files:
        raise bad("Додайте файл")
    if len(files) > FILES:
        raise bad(f"Не більше {FILES} файлів за раз")
    pages, saved = [], []
    for f in files:
        row = await save_file(db, f, user.id, FILE_MB)
        saved.append({"id": str(row.id), "name": row.name, "type": row.type, "url": file_url(row.id), "paper": None})
        await f.seek(0)
        pages.append(ScanPage(type=row.type, data=await f.read()))
    model, key = (await modules.ai_settings(db))["model"], await modules.secret_of(db, "ai")
    names = {x.name: x.id for x in await suppliers(db)}
    known = [(p.key, " · ".join(x for x in (p.item.name, p.size) if x)) for p in (await shelves(db)).places.values()]
    # the model thinks for a while: the base does not wait for it
    await db.commit()
    reading = await invoice_reader.read(key, model, pages, list(names), known) if key else None
    await lock(db)
    return await _draft(db, user, reading, saved, branch_id, names)


async def _draft(
    db: AsyncSession, user: Users, r: Optional[Reading], files: list[dict], branch_id: uuid.UUID, names: dict[str, str]
) -> StockDocs:
    supplier_id = next((i for name, i in names.items() if r and name.lower() == r.supplierName.strip().lower()), None)
    totals = r.model_dump(exclude={"lines", "number"}) if r else {
        "kind": "waybill", "supplierName": "", "withVat": True, "vatRate": None, "net": None, "vat": None, "total": None,
    }
    rows = [{"id": str(uuid.uuid4()), **x.model_dump(include={"text", "unit", "qty", "price", "sum"})} for x in r.lines] if r else []
    data = {**totals, "lines": rows, "skipped": [], "files": files, "failed": r is None}
    lines = await _guess(db, await shelves(db), r, data, supplier_id) if r else []
    number = r.number.strip()[:100] if r else ""
    receipt = {"date": today().isoformat(), "updateCost": True, "lines": lines, "scan": data}
    summary = await receipt_summary(db, supplier_id, number, receipt)
    return await new_doc(db, "receipt", branch_id, user, supplier_id=supplier_id, invoice_no=number, data=receipt, summary=summary)


async def _guess(db: AsyncSession, s: Shelves, r: Reading, scan: dict, supplier_id: Optional[str]) -> list[dict[str, Any]]:
    """What a person chose for the same words of this supplier goes before the guess of the model."""
    q = select(StockAliases).where(StockAliases.supplier_id == supplier_id)
    known = {a.text: a for a in (await db.execute(q)).scalars()}
    last, out = await packs(db), []
    for x, row in zip(r.lines, scan["lines"]):
        a = known.get(alias_text(x.text))
        mine = s.get(a.item_id, a.size_id) if a else None
        p = mine or s.places.get(x.item or "")
        if not p or not 0 <= x.qty <= 10_000_000:
            continue
        pack = last.get(key_of(p.item.id, p.size_id), p.length)
        line, sure = from_scan(row, p.unit, p.area_width, p.width is not None, pack, vat_factor(scan), a.per_pack if mine else None)
        out.append({
            "id": str(uuid.uuid4()), "itemId": p.item.id, "sizeId": p.size_id, **line, "scanId": row["id"],
            "check": not (sure and (mine or x.sure)),
        })
    return out
