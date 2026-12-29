"""A price for the calculators of the panel and a line of an order: the only place where they get it."""
import re
import uuid
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from src.models.constructor import ConstructorProducts
from src.schemas.constructor import CalculatedLine, LineConsumption, LineMaterial, LineWork, WorkStep
from src.services import calculator
from src.services import nomenclature as nom
from src.services.constructor import calculable, product_of
from src.services.equipment import all_machines
from src.services.production import work_minutes
from src.services.sources import build_sources
from src.services.staff import bad, conflict, missing

Json = dict[str, Any]

NOT_FOUND = "Виріб не знайдено"
#: fields of `result` that leave the shelf
_STOCK = re.compile(r"(^|\.)(material|coatingFront|coatingBack)$|^(cup|frame|fixing|shirts)")


async def work_of(db: AsyncSession, rows: list[Json]) -> LineWork:
    """The operations of the workshop and the pause for drying: rows of the price somebody has to do."""
    groups = {str(g.id): g for g in (await nom.load_groups(db)).values()}
    items = await nom.load_items(db)
    by_id = {i.id: i for i in items}
    finishing = [g.finishing for g in groups.values()] + [i.finishing for i in items if i.finishing]
    coats = {c["groupId"] for f in finishing for c in f["coatings"]}
    formats = {str(i.group_id) for i in items if i.sizes or i.roll_widths}
    cups = {str(i.group_id) for i in items if i.cup}

    def done_by_hand(group_id: str) -> bool:
        g = groups.get(group_id)
        return g is not None and (group_id in coats or group_id in cups or (group_id not in formats and not g.attributes))

    # «Приводка за мітками» comes with the cut, it is not a separate operation
    marks = {f"eq:{m.id}/{o['id']}" for m in await all_machines(db) for o in m.options if o["required"]}
    marks &= {f"eq:{b['equipmentId']}/{mode}" for f in finishing for b in f["cut"] for mode in b["modes"]}
    used = [r for r in rows if r["priced"] and r.get("op") and r["qty"]]
    steps = []
    for r in used:
        kind, _, key = r["op"].partition(":")
        if r["op"] not in marks and (kind == "eq" or done_by_hand(key)):
            steps.append(WorkStep(op=r["op"], qty=r["qty"]))
    dry = 0.0
    for r in used:
        i = by_id.get(r.get("itemId"))
        if i:
            dry = max(dry, groups[str(i.group_id)].dry_hours if i.dry_hours is None else i.dry_hours)
    return LineWork(steps=steps, dry_hours=dry)


async def answer(db: AsyncSession, product: Json, values: Json, audience: str) -> Json:
    """`CalculateResponse` of admin-v2. The site gets neither the parts of the price nor the operations."""
    r = await calculator.calculate(product, values, await build_sources(db), audience)
    r["minutes"] = 0
    if audience == "admin":
        r["work"] = (await work_of(db, r["rows"])).model_dump(by_alias=True)
        r["minutes"] = await work_minutes(db, r["work"])
    return r


def without_prices(r: Json) -> Json:
    """for those who do not see «Вартість у замовленнях»"""
    known = r["total"] is not None
    rows = [{**x, "price": 0, "cost": 0} if x["priced"] else x for x in r["rows"]]
    return {**r, "total": 0 if known else None, "perItem": 0 if known else None, "rows": rows}


def _amount(x: float) -> str:
    s = f"{x:,.2f}".rstrip("0").rstrip(".")
    return s.replace(",", "\u00a0").replace(".", ",")


def stock_lines(rows: list[Json]) -> tuple[list[LineMaterial], list[LineConsumption]]:
    """What leaves the stock: the same position in several rows is one line."""
    names: dict[str, tuple[float, str]] = {}
    ids: dict[int, float] = {}
    for r in rows:
        if not r["qty"] or r["price"] is None or not _STOCK.search(r["field"]):
            continue
        if r["label"]:
            names[r["label"]] = (names.get(r["label"], (0, ""))[0] + r["qty"], r["unit"] or "")
        if r.get("itemId"):
            ids[r["itemId"]] = ids.get(r["itemId"], 0) + r["qty"]
    materials = [LineMaterial(name=n, qty=f"{_amount(q)} {unit}".strip()) for n, (q, unit) in names.items()]
    return materials, [LineConsumption(item_id=i, qty=q) for i, q in ids.items()]


async def calculate_line(db: AsyncSession, product_id: uuid.UUID, values: Json) -> CalculatedLine:
    """A line of an order by today's prices. Keep all of it: later the product and the prices may change.

    404 no product, 409 it is switched off, 422 the values give no price (the text is for the manager), 503 no calculator.
    """
    p: Optional[ConstructorProducts] = await product_of(db, product_id)
    if not p:
        raise missing(NOT_FOUND)
    if p.status != "enabled":
        raise conflict(f"Калькулятор виробу «{p.name}» вимкнено")
    r = await answer(db, calculable(p), values, "admin")
    if r["total"] is None:
        raise bad("; ".join(x["message"] for x in r["issues"]) or "Не вдалося порахувати")
    sets = values.get("sets")
    # sets the values do not name are the default of the product
    if sets is None:
        sets = next((x["default"] for x in p.params if x["type"] == "sets"), 1)
    materials, consumption = stock_lines(r["rows"])
    return CalculatedLine(
        product_id=p.id,
        product_name=p.name,
        template_key=p.template_key,
        unit="шт",
        # the run of a booklet is its quantity already
        qty=r["quantity"] * (1 if p.template_key == "booklet" else max(1, sets)),
        price=r["total"],
        materials=materials,
        consumption=consumption,
        minutes=r["minutes"],
        work=r["work"],
        calc=r,
    )
