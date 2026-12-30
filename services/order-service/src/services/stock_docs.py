"""Documents of «Склад»: receipts, write-offs, counts, transfers. The wording is of admin-v2 mocks/stockStore.ts.

A draft changes nothing. A posted document is never edited: it is canceled, and both entries stay.
"""
import copy
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable, Optional, Sequence

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from src.models.nomenclature import NomItems
from src.models.stock import StockAliases, StockDocs, StockLines, StockPacks, StockRolls
from src.models.user import Users
from src.schemas.stock import CountStart, FactInput, ReceiptSave, TransferSave, WriteoffBody
from src.services import nomenclature as nom
from src.services.access import aware, full_name, role_of, utcnow
from src.services.office import suppliers
from src.services.order_base import forbidden
from src.services.pricing import cost_uah
from src.services.staff import KYIV, bad, conflict, missing
from src.services.stock import (
    Place,
    Shelves,
    add_lines,
    balances,
    cancel,
    in_work,
    key_of,
    lines_of,
    lines_text,
    lock,
    new_doc,
    next_roll,
    open_roll,
    post,
    revert,
    shelves,
)
from src.services.stock_model import (
    DOC_LABEL,
    alias_text,
    from_scan,
    line_qty,
    open_scan_lines,
    parse_fact,
    positions,
    round_qty,
    rounded,
    valid_qty,
    vat_factor,
)

Ids = Sequence[uuid.UUID]
NO_DOC = "Документ не знайдено"
NO_COUNT = "Переоблік не знайдено"
DELETED = "Позицію видалено"


# ---------------------------------------------------------------- «Документи»

def _seen(branches: Ids):
    return or_(StockDocs.branch_id.in_(branches), StockDocs.to_branch_id.in_(branches))


async def doc_of(db: AsyncSession, id_: str, branches: Ids, type_: Optional[str] = None, detail: str = NO_DOC) -> StockDocs:
    """A document of a branch the person does not see does not exist for them. Take the lock first to change it."""
    try:
        q = select(StockDocs).where(StockDocs.id == uuid.UUID(id_), _seen(branches))
    except ValueError:
        raise missing(detail)
    if type_:
        q = q.where(StockDocs.type == type_)
    d = (await db.execute(q.options(undefer(StockDocs.data)).execution_options(populate_existing=True))).scalar_one_or_none()
    if not d:
        raise missing(detail)
    return d


def _row(d: StockDocs, money: bool, item_id: Optional[int] = None) -> dict[str, Any]:
    return {
        "id": str(d.id), "type": d.type, "number": d.number, "state": d.state, "at": aware(d.at), "author": d.author,
        "branchId": str(d.branch_id), "summary": d.summary, "orderNo": d.number if d.type == "order" else None, "itemId": item_id,
        # moving between branches costs nothing
        "amount": d.amount if money and d.type != "transfer" else None,
    }


async def documents(
    db: AsyncSession, branches: Ids, money: bool, q: str, types: Optional[list[str]], states: Optional[list[str]],
    from_: Optional[date], to: Optional[date], offset: int, limit: int,
) -> dict[str, Any]:
    where = [_seen(branches)]
    if types is not None:
        where.append(StockDocs.type.in_(types))
    if states is not None:
        where.append(StockDocs.state.in_(states))
    if from_:
        where.append(StockDocs.at >= datetime.combine(from_, time(), KYIV).astimezone(timezone.utc))
    if to:
        where.append(StockDocs.at < datetime.combine(to + timedelta(days=1), time(), KYIV).astimezone(timezone.utc))
    if q:
        where.append(or_(*(x.icontains(q, autoescape=True) for x in (StockDocs.number, StockDocs.summary, StockDocs.author))))
    total = (await db.execute(select(func.count()).select_from(StockDocs).where(*where))).scalar_one()
    page = select(StockDocs).where(*where).order_by(StockDocs.at.desc(), StockDocs.id).offset(offset).limit(limit)
    docs = list((await db.execute(page)).scalars())
    items = {x.doc_id: x.item_id for x in await lines_of(db, [d.id for d in docs if d.type == "close"])}
    end = offset + limit
    return {"total": total, "items": [_row(d, money, items.get(d.id)) for d in docs], "next_cursor": str(end) if end < total else None}


async def open_counts(db: AsyncSession, branches: Ids) -> int:
    q = select(func.count()).select_from(StockDocs).where(StockDocs.state == "counting", StockDocs.branch_id.in_(branches))
    return (await db.execute(q)).scalar_one()


async def document_view(db: AsyncSession, id_: str, branches: Ids, money: bool) -> dict[str, Any]:
    d, s = await doc_of(db, id_, branches), await shelves(db)
    lines = await lines_of(db, [d.id])

    def view(x: StockLines) -> dict[str, Any]:
        p = s.get(x.item_id, x.size_id)
        return {
            "branchId": str(x.branch_id), "itemId": x.item_id, "sizeId": x.size_id, "roll": x.roll, "qty": x.qty,
            "name": p.item.name if p else DELETED, "size": p.size if p else "", "unit": p.unit if p else "sheet",
            "amount": rounded(x.qty * x.cost) if money else None,
        }

    return {
        **_row(d, money, lines[0].item_id if d.type == "close" and lines else None),
        "toBranchId": str(d.to_branch_id) if d.to_branch_id else None, "comment": d.comment, "reason": d.reason,
        "lines": [view(x) for x in lines],
    }


async def cancel_document(db: AsyncSession, user: Users, id_: str, branches: Ids) -> StockDocs:
    """«Скасувати проведення»"""
    await lock(db)
    d = await doc_of(db, id_, branches)
    if d.state != "posted" or d.type not in ("receipt", "writeoff", "count"):
        raise conflict("Цей документ не скасовується")
    if d.type != "writeoff" and role_of(user) != "admin":
        raise forbidden("Скасувати проведення може адміністратор")
    s, lines = await shelves(db), await lines_of(db, [d.id])
    used: list[str] = []
    back: dict[tuple, float] = {}
    for x in lines:
        if x.qty > 0:
            key = (x.item_id, x.size_id, x.branch_id, x.roll)
            back[key] = back.get(key, 0) + x.qty
    for (item_id, size_id, branch_id, number), qty in back.items():
        p, r = s.get(item_id, size_id), s.roll(number)
        if number:
            enough = bool(r) and r.rest_mp >= qty and not r.in_transit and r.branch_id == branch_id
        else:
            enough = not p or p.width is not None or s.on_hand(p, branch_id) >= qty
        if enough:
            continue
        used.append(p.item.name if p else DELETED)
        later = (
            select(StockDocs.number).join(StockLines, StockLines.doc_id == StockDocs.id)
            .where(StockDocs.id != d.id, StockDocs.state != "canceled", StockDocs.at > d.at, StockLines.qty < 0)
            .where(StockLines.item_id == item_id, StockLines.size_id == size_id).order_by(StockDocs.at)
        )
        used += (await db.execute(later)).scalars()
    if used:
        raise conflict(f"Матеріал уже використано: {', '.join(list(dict.fromkeys(used))[:5])}")
    gone = next((x.roll for x in lines if x.qty < 0 and x.roll and not s.roll(x.roll)), None)
    if gone:
        raise conflict(f"Рулон {gone} уже закрито")
    await revert(db, s, d, user)
    if d.type == "receipt":
        for x in lines:
            if x.roll:
                # the number stays in the lines, the roll never was here
                await db.delete(s.roll(x.roll))
        await _costs_back(db, s, d.data.get("costs", []))
    return d


async def _locked_items(db: AsyncSession, ids: Iterable[int]) -> dict[int, NomItems]:
    q = select(NomItems).where(NomItems.id.in_(set(ids))).order_by(NomItems.id).with_for_update()
    return {i.id: i for i in (await db.execute(q.execution_options(populate_existing=True))).scalars()}


async def _costs_back(db: AsyncSession, s: Shelves, costs: list[dict]) -> None:
    """A cost changed again after this receipt stays."""
    items = await _locked_items(db, [c["itemId"] for c in costs])
    changed = []
    for c in costs:
        i = items.get(c["itemId"])
        if i and (i.cost, i.currency) == (c["to"]["value"], c["to"]["currency"]):
            i.cost, i.currency = c["from"]["value"], c["from"]["currency"]
            changed.append(i)
    if changed:
        await nom.reprice(db, s.fx, changed)


async def delete_draft(db: AsyncSession, id_: str, branches: Ids) -> None:
    await lock(db)
    d = await doc_of(db, id_, branches)
    if d.state != "draft":
        raise conflict("Видалити можна лише чернетку")
    await db.delete(d)


# ---------------------------------------------------------------- «Надходження»

async def duplicate_of(db: AsyncSession, supplier_id: Optional[str], invoice_no: str, except_: str = "") -> Optional[str]:
    """the same supplier and invoice in another document"""
    if not supplier_id or not invoice_no.strip():
        return None
    q = select(StockDocs.id, StockDocs.number).where(
        StockDocs.type == "receipt", StockDocs.state != "canceled", StockDocs.supplier_id == supplier_id,
        StockDocs.invoice_no == invoice_no.strip(),
    )
    return next((number for i, number in (await db.execute(q.order_by(StockDocs.at))).all() if str(i) != except_), None)


def _without_money(scan: dict) -> dict:
    """The file shows the prices too."""
    lines = [{**x, "price": None, "sum": None} for x in scan["lines"]]
    return {**scan, "net": None, "vat": None, "total": None, "files": [], "lines": lines}


async def _items_of(db: AsyncSession, s: Shelves, d: StockDocs, money: bool) -> list[dict]:
    keys = {key_of(x["itemId"], x["sizeId"]) for x in d.data["lines"]}
    return [b for b in await balances(db, s, [d.branch_id], money) if b["id"] in keys]


async def receipt_view(db: AsyncSession, id_: str, branches: Ids, money: bool) -> dict[str, Any]:
    d, s = await doc_of(db, id_, branches, "receipt"), await shelves(db)
    scan = d.data.get("scan")
    return {
        **_row(d, money),
        "supplierId": d.supplier_id, "invoiceNo": d.invoice_no, "date": d.data["date"], "updateCost": d.data["updateCost"],
        "lines": [{**x, "price": x["price"] if money else None} for x in d.data["lines"]],
        "scan": scan if money or not scan else _without_money(scan),
        "comment": d.comment, "items": await _items_of(db, s, d, money),
        "duplicate": await duplicate_of(db, d.supplier_id, d.invoice_no, str(d.id)),
        "related": await related_of(db, s, d),
    }


async def _invoice_draft(db: AsyncSession, d: StockDocs) -> Optional[StockDocs]:
    """The draft made from the invoice for goods of this waybill."""
    scan = d.data.get("scan")
    if d.state != "draft" or not scan or scan["kind"] != "waybill" or not d.supplier_id:
        return None
    came = {(x["itemId"], x["sizeId"]) for x in d.data["lines"]}
    q = select(StockDocs).where(
        StockDocs.type == "receipt", StockDocs.state == "draft", StockDocs.branch_id == d.branch_id,
        StockDocs.supplier_id == d.supplier_id, StockDocs.id != d.id,
    )
    for x in (await db.execute(q.order_by(StockDocs.at).options(undefer(StockDocs.data)))).scalars():
        its = x.data.get("scan")
        if its and its["kind"] == "invoice" and any((y["itemId"], y["sizeId"]) in came for y in x.data["lines"]):
            return x
    return None


def _missing(s: Shelves, d: StockDocs, into: StockDocs) -> list[str]:
    """in the invoice, but not in the waybill"""
    came: dict[str, float] = {}
    for x in d.data["lines"]:
        key = key_of(x["itemId"], x["sizeId"])
        came[key] = came.get(key, 0) + line_qty(x["packs"], x["perPack"])
    out = []
    for x in into.data["lines"]:
        key, qty = key_of(x["itemId"], x["sizeId"]), line_qty(x["packs"], x["perPack"])
        have = min(qty, came.get(key, 0))
        came[key] = came.get(key, 0) - have
        if key in s.places and (rest := rounded(qty - have)) > 0:
            out.append(s.places[key].text(rest))
    return out + [f"{x['text']} · {x['qty']:g} {x['unit']}" for x in open_scan_lines(into.data["scan"], into.data["lines"])]


async def related_of(db: AsyncSession, s: Shelves, d: StockDocs) -> Optional[dict[str, Any]]:
    into = await _invoice_draft(db, d)
    return into and {"id": str(into.id), "number": into.number, "invoiceNo": into.invoice_no, "missing": _missing(s, d, into)}


async def merge_receipt(db: AsyncSession, id_: str, branches: Ids) -> StockDocs:
    """The draft of the invoice takes what is in the waybill and keeps its own number; the second draft goes."""
    await lock(db)
    d, s = await doc_of(db, id_, branches, "receipt"), await shelves(db)
    into = await _invoice_draft(db, d)
    if not into:
        raise conflict("Чернетки з рахунку вже немає")
    lost = _missing(s, d, into)
    files = [*d.data["scan"]["files"], *into.data["scan"]["files"]]
    notes = (into.comment, d.comment, f"Рахунок {into.invoice_no}", f"Не приїхало: {'; '.join(lost)}" if lost else "")
    into.comment = "\n".join(x for x in notes if x)
    into.data = {**copy.deepcopy(d.data), "scan": {**copy.deepcopy(d.data["scan"]), "files": files}}
    into.invoice_no, into.summary = d.invoice_no, d.summary
    await db.delete(d)
    return into


async def receipt_summary(db: AsyncSession, supplier_id: Optional[str], invoice_no: str, data: dict) -> str:
    name = next((x.name for x in await suppliers(db) if x.id == supplier_id), "Без постачальника")
    kind = "рахунок" if (data.get("scan") or {}).get("kind") == "invoice" else "накладна"
    return f"{name} · {f'{kind} {invoice_no}' if invoice_no else positions(len(data['lines']))}"


async def save_receipt(
    db: AsyncSession, user: Users, id_: Optional[str], b: ReceiptSave, branch_id: uuid.UUID, branches: Ids, money: bool
) -> StockDocs:
    await lock(db)
    d = await doc_of(db, id_, branches, "receipt") if id_ else None
    if d and d.state != "draft":
        raise conflict("Проведений документ не змінюється")
    if b.post and not (money and role_of(user) == "admin"):
        raise forbidden("Провести надходження може адміністратор")
    if b.supplier_id and b.supplier_id not in {x.id for x in await suppliers(db)}:
        raise bad("Постачальника не знайдено")
    s = await shelves(db)
    was = d.data if d else {}
    known = {x["id"]: x["price"] for x in was.get("lines", [])}
    scan = copy.deepcopy(was.get("scan"))
    rows = {x["id"]: x for x in scan["lines"]} if scan else {}
    if scan:
        scan["skipped"] = [x for x in b.skipped if x in rows]
    lines = []
    for x in b.lines:
        p = s.get(x.item_id, x.size_id)
        if not p:
            raise bad("Позицію не знайдено")
        line = x.model_dump(by_alias=True)
        if not money:
            # who does not see the prices does not change them; the price of a recognised row comes from the document
            row = rows.get(x.scan_id)
            read = row and from_scan(row, p.unit, p.area_width, p.width is not None, x.per_pack, vat_factor(scan), x.per_pack)[0]["price"]
            line["price"] = known.get(x.id, read)
        lines.append(line)
        if not b.post:
            continue
        qty = line_qty(x.packs, x.per_pack)
        if x.check:
            raise bad(f"{p.item.name}: перевірте рядок")
        if qty <= 0 or not valid_qty(qty, p.unit) or (p.width is not None and not (x.packs.is_integer() and x.packs <= 500)):
            raise bad(f"{p.item.name}: перевірте кількість")
        if not x.price:
            raise bad(f"{p.item.name}: вкажіть ціну")
    if b.post and not b.supplier_id:
        raise bad("Виберіть постачальника")
    left = open_scan_lines(scan, lines)
    if b.post and left:
        raise bad(f"Виберіть позицію: {left[0]['text']}")
    if b.post and not lines:
        raise bad("Додайте позиції")

    d = d or await new_doc(db, "receipt", branch_id, user)
    d.branch_id, d.comment, d.supplier_id, d.invoice_no = branch_id, b.comment, b.supplier_id or None, b.invoice_no
    d.data = {"date": b.date.isoformat(), "updateCost": b.update_cost, "lines": lines, "scan": scan}
    d.summary = await receipt_summary(db, d.supplier_id, d.invoice_no, d.data)
    if not b.post:
        return d

    d.at, d.author = utcnow(), full_name(user)
    out: list[StockLines] = []
    for x in b.lines:
        p = s.get(x.item_id, x.size_id)
        cost = p.per_unit(x.price)
        await db.merge(StockPacks(item_id=x.item_id, size_id=x.size_id, per_pack=x.per_pack))
        if x.scan_id in rows and (text := alias_text(rows[x.scan_id]["text"])):
            await db.merge(StockAliases(supplier_id=b.supplier_id, text=text, item_id=x.item_id, size_id=x.size_id, per_pack=x.per_pack))
        if p.width is None:
            out.append(s.line(p, branch_id, line_qty(x.packs, x.per_pack), cost=cost))
            continue
        for _ in range(int(x.packs)):
            r = StockRolls(
                id=uuid.uuid4(), number=await next_roll(db), item_id=x.item_id, size_id=x.size_id, branch_id=branch_id,
                length_m=x.per_pack, rest_mp=0, status="new",
            )
            db.add(r)
            s.rolls.append(r)
            out.append(s.line(p, branch_id, x.per_pack, r.number, cost))
    await post(db, s, d, out)
    if b.update_cost:
        await _new_costs(db, s, d, b)
    return d


async def _new_costs(db: AsyncSession, s: Shelves, d: StockDocs, b: ReceiptSave) -> None:
    """The cost with its selling prices from today; the way back is kept in the document."""
    items = await _locked_items(db, [x.item_id for x in b.lines])
    costs: dict[int, dict] = {}
    for x in b.lines:
        i = items[x.item_id]
        # the material of the client costs nothing
        if i.customer_owned or abs(x.price - cost_uah(i.cost, i.currency, s.fx)) < 0.005:
            continue
        to = {"value": rounded(x.price / s.fx[i.currency], 4), "currency": i.currency}
        # two sizes of one position: the way back leads to the first cost
        first = costs.get(i.id, {"itemId": i.id, "from": {"value": i.cost, "currency": i.currency}})
        costs[i.id] = {**first, "to": to}
        i.cost = to["value"]
    if costs:
        d.data = {**d.data, "costs": list(costs.values())}
        await nom.reprice(db, s.fx, [items[k] for k in costs])


# ---------------------------------------------------------------- «Списання»

async def write_off(db: AsyncSession, user: Users, b: WriteoffBody, branch_id: uuid.UUID) -> StockDocs:
    await lock(db)
    s = await shelves(db)
    p = s.places.get(b.balance_id)
    if not p:
        raise bad("Виберіть позицію")
    if b.qty <= 0 or not valid_qty(b.qty, p.unit):
        raise bad("Вкажіть кількість")
    if not b.reason:
        raise bad("Виберіть причину")
    if b.reason == "Інше" and not b.comment:
        raise bad("Напишіть коментар")
    r = next((x for x in s.rolls_at(p, branch_id) if x.number == b.roll), None) if p.width is not None else None
    if p.width is not None and not r:
        raise bad("Виберіть рулон")
    if b.qty > (r.rest_mp if r else s.on_hand(p, branch_id)):
        raise bad("На складі стільки немає")
    if r:
        open_roll(r)
    d = await new_doc(db, "writeoff", branch_id, user, reason=b.reason, comment=b.comment)
    await post(db, s, d, [s.line(p, branch_id, -b.qty, r.number if r else None)])
    return d


def roll_out(r: StockRolls, width: Optional[float]) -> dict[str, Any]:
    """`Roll` of features/nomenclature/types.ts"""
    return {
        "id": str(r.id), "branchId": str(r.branch_id), "inTransit": r.in_transit, "no": r.number, "width": width or 0,
        "lengthM": r.length_m, "restMp": r.rest_mp, "openedAt": r.opened_at, "status": r.status,
    }


async def close_roll(db: AsyncSession, user: Users, id_: uuid.UUID, core_mm: float, branches: Ids) -> dict[str, Any]:
    """The rest of the book balance goes as the waste of the roll."""
    await lock(db)
    s = await shelves(db)
    r = await db.get(StockRolls, id_)
    if not r or r.branch_id not in branches:
        raise missing("Рулон не знайдено")
    if r.status != "open" or r.in_transit:
        raise conflict("Закрити можна лише відкритий рулон")
    p = s.get(r.item_id, r.size_id)
    if not p:
        raise conflict("Ширину рулону видалено з позиції")
    d = await new_doc(db, "close", r.branch_id, user, number=r.number, comment=f"на гільзі {core_mm:g} мм")
    await post(db, s, d, [s.line(p, r.branch_id, -r.rest_mp, r.number)])
    r.status = "closed"
    return roll_out(r, p.width)


# ---------------------------------------------------------------- «Переоблік»

def _count_places(s: Shelves, b: CountStart) -> list[Place]:
    ids = set(b.group_ids if b.scope == "groups" else b.balance_ids)
    return [
        p for p in s.places.values()
        if b.scope == "all" or (str(p.group.id) if b.scope == "groups" else p.key) in ids
    ]


def _count_summary(b: CountStart, places: list[Place], rows: int) -> str:
    names = list(dict.fromkeys(p.group_name for p in places))
    what = "Весь склад" if b.scope == "all" else f"{', '.join(names[:2])} та інші" if len(names) > 2 else ", ".join(names)
    return f"{what} · {positions(rows)}"


async def start_count(db: AsyncSession, user: Users, b: CountStart, branch_id: uuid.UUID) -> StockDocs:
    await lock(db)
    s = await shelves(db)
    places, lines = _count_places(s, b), []
    for p in places:
        for number in [None] if p.width is None else [r.number for r in s.rolls_at(p, branch_id)]:
            lines.append({
                "id": f"c{len(lines) + 1}", "itemId": p.item.id, "sizeId": p.size_id, "roll": number, "text": "", "fact": None,
                "book": None, "inWork": None, "who": None, "reason": None,
            })
    if not lines:
        raise bad("Немає що рахувати")
    keys = {(x["itemId"], x["sizeId"]) for x in lines}
    going = select(StockDocs).where(StockDocs.state == "counting", StockDocs.branch_id == branch_id).options(undefer(StockDocs.data))
    for d in (await db.execute(going)).scalars():
        if any((x["itemId"], x["sizeId"]) in keys for x in d.data["lines"]):
            raise conflict(f"Частину позицій уже рахують у {d.number}")
    data = {"scope": b.scope, "showBook": b.show_book, "lines": lines}
    return await new_doc(db, "count", branch_id, user, state="counting", data=data, summary=_count_summary(b, places, len(lines)))


class _Book:
    """The books now: the balance and what of it is printed but not written off."""

    def __init__(self, s: Shelves, branch_id: uuid.UUID, work: dict[str, float]):
        self.s, self.branch_id, self.work = s, branch_id, work

    def __call__(self, x: dict) -> dict[str, float]:
        p = self.s.get(x["itemId"], x["sizeId"])
        if not p:
            return {"book": 0, "inWork": 0}
        used = self.work.get(p.key, 0)
        if not x["roll"]:
            return {"book": self.s.on_hand(p, self.branch_id), "inWork": used}
        r = next((r for r in self.s.rolls_at(p, self.branch_id) if r.number == x["roll"]), None)
        taken = next((n for y, n in self.s.from_rolls(p, self.branch_id, used) if y is r), 0) if used and r else 0
        return {"book": r.rest_mp if r else 0, "inWork": taken}


async def _book(db: AsyncSession, s: Shelves, d: StockDocs) -> _Book:
    return _Book(s, d.branch_id, await in_work(db, s, [d.branch_id]))


async def count_view(db: AsyncSession, id_: str, branches: Ids, money: bool) -> dict[str, Any]:
    d, s = await doc_of(db, id_, branches, "count", NO_COUNT), await shelves(db)
    live = await _book(db, s, d)
    shown = money or d.data["showBook"]
    rows = []
    for x in d.data["lines"]:
        p = s.get(x["itemId"], x["sizeId"])
        if not p:
            continue
        b = {k: x[k] for k in ("book", "inWork")} if x["fact"] is not None else live(x) if d.state == "counting" else None
        expected = rounded(b["book"] - b["inWork"]) if b else None
        diff = rounded(x["fact"] - expected) if x["fact"] is not None else None
        rows.append({
            **{k: x[k] for k in ("id", "roll", "text", "fact", "who", "reason")},
            "name": p.item.name, "size": p.size, "groupId": str(p.group.id), "groupName": p.group_name, "unit": p.unit,
            "book": b["book"] if shown and b else None, "inWork": b["inWork"] if shown and b else None,
            "expected": expected if shown else None, "diff": diff if shown else None,
            "amount": rounded(diff * s.cost(p)) if money and diff is not None else None,
        })
    return {
        "id": str(d.id), "number": d.number, "state": d.state, "branchId": str(d.branch_id), "startedAt": aware(d.created_at),
        "author": d.author, "showBook": d.data["showBook"], "rows": rows,
    }


async def set_fact(db: AsyncSession, user: Users, id_: str, line_id: str, b: FactInput, branches: Ids) -> StockDocs:
    """The books are fixed at this moment, so later movements do not spoil the difference."""
    await lock(db)
    d = await doc_of(db, id_, branches, "count", NO_COUNT)
    data = copy.deepcopy(d.data)
    x = next((x for x in data["lines"] if x["id"] == line_id), None)
    if not x:
        raise missing("Рядок не знайдено")
    if d.state != "counting":
        raise conflict("Переоблік уже закінчено")
    if "reason" in b.model_fields_set:
        x["reason"] = b.reason
    if b.text is not None and not b.text.strip():
        x |= {"text": "", "fact": None, "book": None, "inWork": None, "who": None, "reason": None}
    elif b.text is not None:
        s, fact = await shelves(db), parse_fact(b.text)
        p = s.get(x["itemId"], x["sizeId"])
        if fact is None or not p or not valid_qty(fact, p.unit):
            raise bad("Введіть число або суму, наприклад 3*250+120")
        x |= {"text": b.text.strip(), "fact": fact, "who": full_name(user), **(await _book(db, s, d))(x)}
    d.data = data
    return d


async def post_count(db: AsyncSession, user: Users, id_: str, branches: Ids) -> StockDocs:
    if role_of(user) != "admin":
        raise forbidden("Провести переоблік може адміністратор")
    await lock(db)
    d = await doc_of(db, id_, branches, "count", NO_COUNT)
    if d.state != "counting":
        raise conflict("Переоблік уже закінчено")
    if all(x["fact"] is None for x in d.data["lines"]):
        raise bad("Ще нічого не пораховано")
    s, out = await shelves(db), []
    for x in d.data["lines"]:
        p = s.get(x["itemId"], x["sizeId"])
        if x["fact"] is None or not p:
            continue
        # a roll closed or sent away after it was counted has nothing to correct
        if x["roll"] and all(r.number != x["roll"] for r in s.rolls_at(p, d.branch_id)):
            continue
        qty = round_qty(x["fact"] - (x["book"] - x["inWork"]), p.unit)
        if qty:
            out.append(s.line(p, d.branch_id, qty, x["roll"]))
    d.at, d.author = utcnow(), full_name(user)
    await post(db, s, d, out)
    return d


async def drop_count(db: AsyncSession, user: Users, id_: str, branches: Ids) -> StockDocs:
    await lock(db)
    d = await doc_of(db, id_, branches, "count", NO_COUNT)
    if d.state != "counting":
        raise conflict("Переоблік уже закінчено")
    cancel(d, user)
    return d


# ---------------------------------------------------------------- «Переміщення»

async def transfer_view(db: AsyncSession, id_: str, branches: Ids, money: bool) -> dict[str, Any]:
    d, s = await doc_of(db, id_, branches, "transfer"), await shelves(db)
    return {
        **_row(d, money), **d.data, "toBranchId": str(d.to_branch_id), "comment": d.comment,
        "items": await _items_of(db, s, d, money), "canAccept": d.state == "transit" and d.to_branch_id in branches,
    }


async def save_transfer(db: AsyncSession, user: Users, id_: Optional[str], b: TransferSave, branches: Ids) -> StockDocs:
    if b.from_branch_id not in branches:
        raise missing(NO_DOC)
    await lock(db)
    d = await doc_of(db, id_, branches, "transfer") if id_ else None
    if d and d.state != "draft":
        raise conflict("Відправлене переміщення не змінюється")
    s = await shelves(db)
    if b.to_branch_id not in s.branches or b.from_branch_id == b.to_branch_id:
        raise bad("Виберіть дві різні філії")
    lines = [{**x.model_dump(by_alias=True), "received": None} for x in b.lines]
    wanted: dict[tuple[str, Optional[str]], float] = {}
    out: list[StockLines] = []
    if b.send and not lines:
        raise bad("Додайте позиції")
    for x in lines:
        p = s.get(x["itemId"], x["sizeId"])
        if not p:
            raise bad("Позицію не знайдено")
        if not b.send:
            continue
        r = next((r for r in s.rolls_at(p, b.from_branch_id) if r.number == x["roll"]), None) if p.width is not None else None
        if p.width is not None and not r:
            raise bad(f"{p.item.name}: виберіть рулон")
        # a roll moves whole
        x["roll"], x["qty"] = (r.number, r.rest_mp) if r else (None, x["qty"])
        if x["qty"] <= 0 or not valid_qty(x["qty"], p.unit):
            raise bad(f"{p.item.name}: вкажіть кількість")
        key = p.key, x["roll"]
        wanted[key] = wanted.get(key, 0) + x["qty"]
        if wanted[key] > (r.rest_mp if r else s.on_hand(p, b.from_branch_id)):
            raise bad(f"{p.item.name}: на складі стільки немає")
        out.append(s.line(p, b.from_branch_id, -x["qty"], x["roll"]))
    d = d or await new_doc(db, "transfer", b.from_branch_id, user)
    d.branch_id, d.to_branch_id, d.comment = b.from_branch_id, b.to_branch_id, b.comment
    d.data = {"sent": None, "accepted": None, "lossNo": None, "lines": lines}
    d.summary = f"{s.branches[b.from_branch_id]} – {s.branches[b.to_branch_id]} · {positions(len(lines))}"
    if not b.send:
        return d
    d.at, d.author, d.state = utcnow(), full_name(user), "transit"
    d.data = {**d.data, "sent": {"at": d.at.isoformat(), "by": d.author}}
    await _move(db, s, d, out)
    for x in out:
        if x.roll:
            s.roll(x.roll).in_transit = d.number
    return d


async def _move(db: AsyncSession, s: Shelves, d: StockDocs, lines: list[StockLines]) -> None:
    """A roll keeps its metres, it only leaves the shelf."""
    await add_lines(db, s, d, [x for x in lines if not x.roll])
    for x in lines:
        if x.roll:
            x.doc_id = d.id
            db.add(x)


async def _in_transit(db: AsyncSession, id_: str, branches: Ids, detail: str) -> StockDocs:
    d = await doc_of(db, id_, branches, "transfer")
    if d.state != "transit":
        raise conflict(detail)
    return d


async def accept_transfer(db: AsyncSession, user: Users, id_: str, received: dict[str, float], branches: Ids) -> StockDocs:
    await lock(db)
    d = await _in_transit(db, id_, branches, "Переміщення вже прийнято або скасовано")
    if d.to_branch_id not in branches:
        raise forbidden("Приймає працівник філії, куди везуть")
    s, to = await shelves(db), d.to_branch_id
    lines, into, lost = copy.deepcopy(d.data["lines"]), [], []
    for x in lines:
        p, n = s.get(x["itemId"], x["sizeId"]), received.get(x["id"])
        if not p:
            raise conflict("Позицію не знайдено")
        if n is None or not valid_qty(n, p.unit):
            raise bad(f"{p.item.name}: вкажіть, скільки приїхало")
        if n > x["qty"]:
            raise bad(f"{p.item.name}: приїхало більше, ніж відправлено")
        x["received"] = n
        into.append(s.line(p, to, x["qty"], x["roll"]))
        if n < x["qty"]:
            lost.append(s.line(p, to, rounded(n - x["qty"]), x["roll"]))
    await _move(db, s, d, into)
    for x in lines:
        if x["roll"]:
            r = s.roll(x["roll"])
            r.branch_id, r.in_transit = to, None
    loss = None
    if lost:
        w = await new_doc(db, "writeoff", to, user, reason="Втрачено в дорозі", comment=d.number)
        await post(db, s, w, lost)
        loss = w.number
    d.state, d.amount = "posted", 0
    d.data = {**d.data, "lines": lines, "lossNo": loss, "accepted": {"at": utcnow().isoformat(), "by": full_name(user)}}
    return d


async def cancel_transfer(db: AsyncSession, user: Users, id_: str, branches: Ids) -> StockDocs:
    """The goods come back to the branch they left."""
    await lock(db)
    d, s = await _in_transit(db, id_, branches, "Скасувати можна лише переміщення в дорозі"), await shelves(db)
    lines = await lines_of(db, [d.id])
    s.apply([x for x in lines if not x.roll], -1)
    db.add_all(s.added)
    for x in lines:
        if x.roll:
            s.roll(x.roll).in_transit = None
    cancel(d, user)
    return d


# ---------------------------------------------------------------- «Рулони» and «Рух» of the item card

async def rolls_of(db: AsyncSession, i: NomItems, branches: Ids) -> list[dict[str, Any]]:
    """the open ones first, the used up last"""
    q = select(StockRolls).where(StockRolls.item_id == i.id, StockRolls.branch_id.in_(branches))
    width = {w["id"]: w["width"] for w in i.roll_widths}
    rows = sorted((await db.execute(q)).scalars(), key=lambda r: (("open", "new", "closed").index(r.status), r.number))
    return [roll_out(r, width.get(r.size_id)) for r in rows]


async def movements_of(db: AsyncSession, i: NomItems, branches: Ids) -> list[dict[str, Any]]:
    """Newest first; the balance after each movement is counted back from the present one."""
    s = await shelves(db)
    q = (
        select(StockLines, StockDocs).join(StockDocs, StockDocs.id == StockLines.doc_id)
        .where(StockLines.item_id == i.id, StockLines.branch_id.in_(branches))
    )
    entries = []
    for x, d in (await db.execute(q)).all():
        entries.append((aware(x.at), False, x, d))
        if d.canceled_at:
            entries.append((aware(d.canceled_at), True, x, d))
    entries.sort(key=lambda e: (e[0], e[1], e[2].id), reverse=True)
    rest: dict[Any, float] = {}
    out = []
    for at, back, x, d in entries:
        p = s.get(x.item_id, x.size_id)
        if not p:
            continue
        qty = -x.qty if back else x.qty
        key = x.roll or (x.branch_id, x.size_id)
        if key not in rest:
            r = s.roll(x.roll)
            rest[key] = (r.rest_mp if r and not r.in_transit else 0) if x.roll else s.on_hand(p, x.branch_id)
        after = rest[key]
        rest[key] = rounded(after - qty)
        where = s.branches[x.branch_id] if d.type == "transfer" or len(s.branches) > 1 else ""
        note = " · ".join(t for t in (p.size, d.reason, d.comment if d.type == "close" else "", where) if t)
        named = d.type in ("order", "close")
        out.append({
            "id": f"{x.id}{'-back' if back else ''}", "at": at,
            "doc": f"{'Скасовано: ' if back else ''}{DOC_LABEL[d.type]}{'' if named else f' {d.number}'}",
            "orderNo": d.number if d.type == "order" else None, "note": note or None, "rollNo": x.roll, "unit": p.unit, "delta": qty,
            "rest": after if x.roll or p.width is None else None, "who": d.canceled_by if back else d.author,
        })
    return out
