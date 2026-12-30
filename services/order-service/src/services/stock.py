"""«Склад»: what lies in every branch, the reserve of the orders and the write-off at «Готово».

A balance changes only in `Shelves.apply`, together with the lines of a document. Every change takes `lock` first, after
the order it belongs to and before the positions, so two people never take the same sheets.
"""
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Iterable, Optional, Sequence

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.nomenclature import NomGroups, NomItems, NomNodes
from src.models.order import OrderItems, Orders
from src.models.staff import Branches
from src.models.stock import StockBalances, StockDocs, StockLines, StockPacks, StockRolls
from src.services import nomenclature as nom
from src.services.access import SYSTEM, aware, full_name, utcnow
from src.services.office import current_fx
from src.services.order_base import next_number
from src.services.order_states import STATUSES, stage
from src.services.pricing import Fx, cost_uah
from src.services.staff import bad, today
from src.services.stock_model import FORMATS, positions, qty_unit, round_qty, rounded, valid_qty

DONE, PRINTING, PRINTED = stage("done"), stage("printing"), stage("printed")
# from «Очікує» until «Готово»
RESERVING = tuple(s for s in STATUSES if stage("pending") <= stage(s) < DONE)
PREFIX = {"receipt": "ПН", "writeoff": "СП", "count": "ПО", "transfer": "ПМ"}


async def lock(db: AsyncSession) -> None:
    """One change of the stock at a time, till the commit."""
    if db.get_bind().dialect.name == "postgresql":
        await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('stock'))"))


# ---------------------------------------------------------------- places: a position in one size

@dataclass(frozen=True, eq=False)
class Place:
    item: NomItems
    group: NomGroups
    group_name: str
    size_id: str
    # roll positions
    width: Optional[float]
    size: str
    # «В упаковці» of a roll
    length: Optional[float]

    @property
    def key(self) -> str:
        return key_of(self.item.id, self.size_id)

    @property
    def unit(self) -> str:
        if self.width is not None or self.group.unit == "mp":
            return "mp"
        return "pcs" if self.group.unit == "pcs" else "sheet"

    @property
    def area_width(self) -> Optional[float]:
        return self.width if self.group.unit == "m2" else None

    def per_unit(self, price: float) -> float:
        """₴ per unit of the stock from ₴ per unit of the price"""
        return price if self.area_width is None else price * self.area_width / 1000

    def text(self, qty: float) -> str:
        return " · ".join(x for x in (self.item.name, self.size, qty_unit(qty, self.unit)) if x)


def key_of(item_id: int, size_id: str) -> str:
    return f"{item_id}:{size_id}"


def _size(i: NomItems, s: dict) -> str:
    if not s["w"]:
        return i.attributes.get("Розмір", "")
    return FORMATS.get(f"{s['w']:g}x{s['h']:g}") or f"{s['w']:g} × {s['h']:g}"


def places_of(i: NomItems, g: NomGroups, group_name: str) -> list[Place]:
    """Works and operations do not lie on a shelf."""
    if g.service or g.unit == "op":
        return []
    if i.carrier == "roll":
        return [Place(i, g, group_name, w["id"], w["width"], f"{w['width']:g} мм", w["lengthM"]) for w in i.roll_widths]
    return [Place(i, g, group_name, s["id"], None, _size(i, s), None) for s in i.sizes]


def _walk(nodes: dict[uuid.UUID, NomNodes], parent: Optional[uuid.UUID] = None) -> list[NomNodes]:
    """the groups as they stand in the tree"""
    out = []
    for n in nom.children(nodes, parent):
        out += [n] if n.kind == "group" else _walk(nodes, n.id)
    return out


@dataclass
class Shelves:
    """The stock of every branch at one moment."""

    fx: Fx
    # in the order of the nomenclature
    places: dict[str, Place]
    balances: dict[tuple[str, uuid.UUID], StockBalances]
    # not used up; those between branches too
    rolls: list[StockRolls]
    branches: dict[uuid.UUID, str]
    added: list[Any] = field(default_factory=list)

    def get(self, item_id: int, size_id: str) -> Optional[Place]:
        return self.places.get(key_of(item_id, size_id))

    def cost(self, p: Place) -> float:
        """₴ per unit of the stock"""
        return p.per_unit(cost_uah(p.item.cost, p.item.currency, self.fx))

    def rolls_at(self, p: Place, branch_id: Optional[uuid.UUID] = None) -> list[StockRolls]:
        return [
            r for r in self.rolls
            if r.item_id == p.item.id and r.size_id == p.size_id and r.status != "closed" and not r.in_transit
            and branch_id in (None, r.branch_id)
        ]

    def roll(self, number: Optional[str]) -> Optional[StockRolls]:
        return next((r for r in self.rolls if r.number == number), None) if number else None

    def on_hand(self, p: Place, branch_id: uuid.UUID) -> float:
        if p.width is not None:
            return rounded(sum(r.rest_mp for r in self.rolls_at(p, branch_id)))
        row = self.balances.get((p.key, branch_id))
        return row.qty if row else 0

    def apply(self, lines: Iterable[StockLines], sign: int = 1) -> None:
        """The only place where a balance changes."""
        for x in lines:
            p = self.get(x.item_id, x.size_id)
            if x.roll:
                r = self.roll(x.roll)
                if r:
                    r.rest_mp = rounded(r.rest_mp + x.qty * sign)
            # metres without a roll: there was nothing to take them from
            elif p and p.width is None:
                row = self.balances.get((p.key, x.branch_id))
                if not row:
                    row = StockBalances(item_id=x.item_id, size_id=x.size_id, branch_id=x.branch_id, qty=0)
                    self.balances[p.key, x.branch_id] = row
                    self.added.append(row)
                row.qty = rounded(row.qty + x.qty * sign)

    def from_rolls(self, p: Place, branch_id: uuid.UUID, qty: float) -> list[tuple[StockRolls, float]]:
        """m.p. are taken from the open roll, then from the new ones; the last one goes below zero"""
        rolls = sorted(self.rolls_at(p, branch_id), key=lambda r: (r.status != "open", r.number))
        out, left = [], qty
        for n, r in enumerate(rolls, 1):
            take = left if n == len(rolls) else min(left, max(0, r.rest_mp))
            if take > 0:
                out.append((r, rounded(take)))
            left = rounded(left - take)
        return out

    def take(self, p: Place, branch_id: uuid.UUID, qty: float) -> list[StockLines]:
        """Lines that take `qty` from the shelf; a new roll becomes open."""
        if p.width is None:
            return [self.line(p, branch_id, -qty)]
        parts = self.from_rolls(p, branch_id, qty)
        for r, _ in parts:
            open_roll(r)
        return [self.line(p, branch_id, -n, r.number) for r, n in parts] or [self.line(p, branch_id, -qty)]

    def line(self, p: Place, branch_id: uuid.UUID, qty: float, roll: Optional[str] = None, cost: Optional[float] = None) -> StockLines:
        cost = self.cost(p) if cost is None else cost
        return StockLines(branch_id=branch_id, item_id=p.item.id, size_id=p.size_id, roll=roll, qty=qty, cost=cost, at=utcnow())


def open_roll(r: StockRolls) -> None:
    if r.status == "new":
        r.status, r.opened_at = "open", today()


async def shelves(db: AsyncSession) -> Shelves:
    nodes, groups = await nom.load_nodes(db), await nom.load_groups(db)
    items: dict[uuid.UUID, list[NomItems]] = {}
    for i in await nom.load_items(db):
        items.setdefault(i.group_id, []).append(i)
    places = [p for n in _walk(nodes) for i in items.get(n.id, []) for p in places_of(i, groups[n.id], n.name)]
    # another person may have changed them while this request waited for the lock
    fresh = {"populate_existing": True}
    balances = (await db.execute(select(StockBalances).execution_options(**fresh))).scalars()
    rolls = (await db.execute(select(StockRolls).where(StockRolls.status != "closed").order_by(StockRolls.number).execution_options(**fresh))).scalars()
    names = (await db.execute(select(Branches.id, Branches.name))).all()
    return Shelves(
        fx=await current_fx(db),
        places={p.key: p for p in places},
        balances={(key_of(b.item_id, b.size_id), b.branch_id): b for b in balances},
        rolls=list(rolls),
        branches=dict(names),
    )


# ---------------------------------------------------------------- orders: reserve, in work, write-off at «Готово»

def takes_of(s: Shelves, consumption: Iterable[dict]) -> dict[str, float]:
    """What an order takes, by places: the calculator uses the first size (width) of a position."""
    first: dict[int, Place] = {}
    for p in s.places.values():
        first.setdefault(p.item.id, p)
    out: dict[str, float] = {}
    for c in consumption:
        p = first.get(c["itemId"])
        # the material of the client is not ours
        if not p or p.item.customer_owned:
            continue
        # m² → m.p.
        out[p.key] = out.get(p.key, 0) + (c["qty"] if p.area_width is None else c["qty"] * 1000 / p.area_width)
    return {k: rounded(q) if s.places[k].unit == "mp" else float(-int(-(q - 1e-9) // 1)) for k, q in out.items()}


def order_takes(s: Shelves, o: Orders) -> dict[str, float]:
    return takes_of(s, [c for i in o.items for c in i.consumption or []])


async def taken_by(db: AsyncSession, s: Shelves, branches: Sequence[uuid.UUID], statuses: Iterable[str]) -> dict[str, float]:
    """key → quantity of the orders in these states, at the branches that make them"""
    q = (
        select(Orders.id, OrderItems.consumption).join(OrderItems, OrderItems.order_id == Orders.id)
        .where(Orders.status.in_(list(statuses)), Orders.production_branch_id.in_(branches))
    )
    orders: dict[uuid.UUID, list[dict]] = {}
    for order_id, consumption in (await db.execute(q)).all():
        orders.setdefault(order_id, []).extend(consumption or [])
    out: dict[str, float] = {}
    for consumption in orders.values():
        for key, qty in takes_of(s, consumption).items():
            out[key] = rounded(out.get(key, 0) + qty)
    return out


async def reserve(db: AsyncSession, s: Shelves, branches: Sequence[uuid.UUID]) -> dict[str, float]:
    return await taken_by(db, s, branches, RESERVING)


async def in_work(db: AsyncSession, s: Shelves, branches: Sequence[uuid.UUID]) -> dict[str, float]:
    """printed, but not written off yet: it is not on the shelf"""
    return await taken_by(db, s, branches, [x for x in RESERVING if stage(x) >= PRINTED])


async def for_calculator(db: AsyncSession) -> tuple[dict[int, float], dict[int, float]]:
    """position → stock and reserve in all branches (sheets, pieces, m.p.)"""
    s = await shelves(db)
    stock: dict[int, float] = {}
    for p in s.places.values():
        stock[p.item.id] = rounded(stock.get(p.item.id, 0) + sum(s.on_hand(p, b) for b in s.branches))
    kept: dict[int, float] = {}
    for key, qty in (await reserve(db, s, list(s.branches))).items():
        i = s.places[key].item.id
        kept[i] = rounded(kept.get(i, 0) + qty)
    return stock, kept


# ---------------------------------------------------------------- documents

def amount_of(lines: Iterable[StockLines]) -> float:
    return rounded(sum(x.qty * x.cost for x in lines))


def lines_text(s: Shelves, lines: Sequence[StockLines], reason: Optional[str] = None) -> str:
    """Metres taken from two rolls are one position."""
    keys = {key_of(x.item_id, x.size_id) for x in lines}
    p = s.places.get(next(iter(keys))) if len(keys) == 1 else None
    what = p.text(abs(sum(x.qty for x in lines))) if p else positions(len(keys))
    return " · ".join(x for x in (what, reason) if x)


async def new_doc(db: AsyncSession, type_: str, branch_id: uuid.UUID, user: Any, **values: Any) -> StockDocs:
    number = values.pop("number", None) or f"{PREFIX[type_]}-{await next_number(db, PREFIX[type_])}"
    values = {"state": "draft", "comment": "", "summary": "", "invoice_no": "", "data": {}, **values}
    d = StockDocs(id=uuid.uuid4(), type=type_, number=number, branch_id=branch_id, author=full_name(user), at=utcnow(), **values)
    db.add(d)
    # its lines refer to it
    await db.flush()
    return d


async def add_lines(db: AsyncSession, s: Shelves, d: StockDocs, lines: list[StockLines]) -> None:
    """Writes the lines and changes the balances."""
    for x in lines:
        x.doc_id = d.id
    db.add_all(lines)
    s.apply(lines)
    db.add_all(s.added)
    s.added.clear()
    await db.flush()


async def post(db: AsyncSession, s: Shelves, d: StockDocs, lines: list[StockLines]) -> None:
    await add_lines(db, s, d, lines)
    d.state, d.amount = "posted", amount_of(lines)
    d.summary = d.summary or lines_text(s, lines, d.reason)


async def lines_of(db: AsyncSession, doc_ids: Iterable[uuid.UUID]) -> list[StockLines]:
    q = select(StockLines).where(StockLines.doc_id.in_(list(doc_ids))).order_by(StockLines.id)
    return list((await db.execute(q)).scalars())


def cancel(d: StockDocs, user: Any) -> None:
    d.state, d.canceled_at, d.canceled_by = "canceled", utcnow(), full_name(user)


async def revert(db: AsyncSession, s: Shelves, d: StockDocs, user: Any) -> None:
    """The balance goes back, both entries stay in the movement of the position."""
    s.apply(await lines_of(db, [d.id]), -1)
    db.add_all(s.added)
    s.added.clear()
    cancel(d, user)
    await db.flush()


# ---------------------------------------------------------------- an order moves

async def _order_docs(db: AsyncSession, o: Orders) -> list[StockDocs]:
    q = select(StockDocs).where(StockDocs.order_id == o.id, StockDocs.type == "order").order_by(StockDocs.at.desc())
    return list((await db.execute(q.execution_options(populate_existing=True))).scalars())


def _same(lines: Sequence[StockLines], takes: dict[str, float], branch_id: uuid.UUID) -> bool:
    was: dict[str, float] = {}
    for x in lines:
        was[key_of(x.item_id, x.size_id)] = rounded(was.get(key_of(x.item_id, x.size_id), 0) - x.qty)
    return was == takes and all(x.branch_id == branch_id for x in lines)


async def _write_off(db: AsyncSession, s: Shelves, o: Orders, takes: dict[str, float], docs: list[StockDocs]) -> None:
    takes = {k: q for k, q in takes.items() if q > 0}
    if not takes:
        return
    branch_id = o.production_branch_id
    # made ready once more: the same rolls, one of them may be closed since then
    old = await lines_of(db, [docs[0].id]) if docs else []
    if _same(old, takes, branch_id):
        lines = [s.line(s.places[key_of(x.item_id, x.size_id)], branch_id, x.qty, x.roll) for x in old]
    else:
        lines = [x for key, qty in takes.items() for x in s.take(s.places[key], branch_id, qty)]
    d = await new_doc(db, "order", branch_id, SYSTEM, number=o.number, order_id=o.id)
    await post(db, s, d, lines)


async def follow_order(db: AsyncSession, o: Orders, before: str) -> None:
    """At «Готово» the materials leave the stock; an order taken back returns them. Call it after every change of a state."""
    was, now = stage(before) >= DONE, stage(o.status) >= DONE
    # what was made for a canceled or returned order is gone
    if was == now or stage(o.status) < 0:
        return
    await lock(db)
    docs = await _order_docs(db, o)
    posted = next((d for d in docs if d.state == "posted"), None)
    if now and not posted:
        s = await shelves(db)
        await _write_off(db, s, o, order_takes(s, o), docs)
    elif not now and posted:
        await revert(db, await shelves(db), posted, SYSTEM)


def on_press(status: str) -> bool:
    """Canceled now, it leaves used material: how much is asked. Before that the reserve simply goes."""
    return PRINTING <= stage(status) < DONE


async def materials_to_ask(db: AsyncSession, o: Orders) -> list[dict[str, Any]]:
    if not on_press(o.status):
        return []
    s = await shelves(db)
    return [
        {"balanceId": k, "name": p.item.name, "size": p.size, "unit": p.unit, "qty": qty}
        for k, qty in order_takes(s, o).items() if (p := s.places[k])
    ]


async def write_off_canceled(db: AsyncSession, o: Orders, taken: Optional[list[Any]]) -> None:
    """Before the state changes."""
    asked = {m["balanceId"]: m for m in await materials_to_ask(db, o)}
    if asked and taken is None:
        raise bad("Вкажіть, скільки матеріалу списати")
    takes = {x.balance_id: x.qty for x in taken or []}
    if len(takes) < len(taken or []) or any(
        k not in asked or qty > asked[k]["qty"] or not valid_qty(qty, asked[k]["unit"]) for k, qty in takes.items()
    ):
        raise bad("Перевірте кількість матеріалу")
    if any(takes.values()):
        await lock(db)
        await _write_off(db, await shelves(db), o, takes, [])


# ---------------------------------------------------------------- «Залишки»

async def last_moves(db: AsyncSession, branches: Sequence[uuid.UUID]) -> dict[str, datetime]:
    at = func.max(func.coalesce(StockDocs.canceled_at, StockLines.at))
    q = (
        select(StockLines.item_id, StockLines.size_id, at).join(StockDocs, StockDocs.id == StockLines.doc_id)
        .where(StockLines.branch_id.in_(branches)).group_by(StockLines.item_id, StockLines.size_id)
    )
    return {key_of(i, size): aware(x) for i, size, x in (await db.execute(q)).all()}


async def coming(db: AsyncSession, branches: Sequence[uuid.UUID]) -> dict[str, float]:
    """on the way from these branches or to them"""
    q = (
        select(StockLines.item_id, StockLines.size_id, func.sum(-StockLines.qty)).join(StockDocs, StockDocs.id == StockLines.doc_id)
        .where(StockDocs.type == "transfer", StockDocs.state == "transit")
        .where(StockDocs.branch_id.in_(branches) | StockDocs.to_branch_id.in_(branches))
        .group_by(StockLines.item_id, StockLines.size_id)
    )
    return {key_of(i, size): rounded(float(n)) for i, size, n in (await db.execute(q)).all()}


async def packs(db: AsyncSession) -> dict[str, float]:
    return {key_of(p.item_id, p.size_id): p.per_pack for p in (await db.execute(select(StockPacks))).scalars()}


async def balances(db: AsyncSession, s: Shelves, branches: Sequence[uuid.UUID], money: bool) -> list[dict[str, Any]]:
    """`Balance` of features/stock/types.ts; `money` — with the cost."""
    reserved, last = await reserve(db, s, branches), await last_moves(db, branches)
    on_way, known = await coming(db, branches), await packs(db)
    out = []
    for key, p in s.places.items():
        by_branch = {str(b): s.on_hand(p, b) for b in branches}
        stock, kept = rounded(sum(by_branch.values())), reserved.get(key, 0)
        rolls = [r for r in s.rolls_at(p) if r.branch_id in branches] if p.width is not None else []
        out.append({
            "id": key, "itemId": p.item.id, "sizeId": p.size_id, "name": p.item.name, "article": p.item.article,
            "groupId": str(p.group.id), "groupName": p.group_name, "size": p.size, "unit": p.unit, "carrier": p.item.carrier,
            "onHand": stock, "reserved": kept, "available": rounded(stock - kept), "lastAt": last.get(key),
            "rolls": [{"no": r.number, "restMp": r.rest_mp, "branchId": str(r.branch_id)} for r in rolls],
            "byBranch": by_branch if len(branches) > 1 else None, "inTransit": on_way.get(key, 0), "areaWidth": p.area_width,
            "perPack": known.get(key, p.length), "supplierId": p.item.supplier_id,
            "value": rounded(stock * s.cost(p)) if money else None,
            "costUah": cost_uah(p.item.cost, p.item.currency, s.fx) if money else None,
        })
    return out


# ---------------------------------------------------------------- a position of the nomenclature

@dataclass
class Rests:
    """What lies in all branches: the cards and the list of the nomenclature."""

    sizes: dict[tuple[int, str], float]
    items: dict[int, float]


async def rests(db: AsyncSession) -> Rests:
    sizes: dict[tuple[int, str], float] = {}
    q = select(StockBalances.item_id, StockBalances.size_id, StockBalances.qty)
    rolls = select(StockRolls.item_id, StockRolls.size_id, StockRolls.rest_mp).where(
        StockRolls.status != "closed", StockRolls.in_transit.is_(None)
    )
    for item_id, size_id, qty in [*(await db.execute(q)).all(), *(await db.execute(rolls)).all()]:
        sizes[item_id, size_id] = rounded(sizes.get((item_id, size_id), 0) + qty)
    items: dict[int, float] = {}
    for (item_id, _), qty in sizes.items():
        items[item_id] = rounded(items.get(item_id, 0) + qty)
    return Rests(sizes, items)


async def used_sizes(db: AsyncSession, item_id: int) -> set[str]:
    """Sizes with something on a shelf or on the way: they stay in the card."""
    on = select(StockBalances.size_id).where(StockBalances.item_id == item_id, StockBalances.qty != 0)
    rolls = select(StockRolls.size_id).where(StockRolls.item_id == item_id, StockRolls.status != "closed")
    moving = (
        select(StockLines.size_id).join(StockDocs, StockDocs.id == StockLines.doc_id)
        .where(StockLines.item_id == item_id, StockDocs.state == "transit")
    )
    return {x for q in (on, rolls, moving) for x in (await db.execute(q)).scalars()}


async def next_roll(db: AsyncSession) -> str:
    return f"R-{await next_number(db, 'R'):04d}"


def split_rolls(total: float, length: float) -> list[float]:
    """An opening balance in metres → whole rolls and the rest of an open one."""
    if not 0 < length or total / length > 200:
        # not a real length: one roll, the metres are not lost
        return [total] if total > 0 else []
    whole = int(total // length)
    rest = rounded(total - whole * length)
    return [length] * whole + ([rest] if rest > 0 else [])


async def opening(db: AsyncSession, i: NomItems, branch_id: uuid.UUID, stock: dict[str, float]) -> None:
    """What lies there when a position is entered."""
    if i.carrier != "roll":
        db.add_all(StockBalances(item_id=i.id, size_id=k, branch_id=branch_id, qty=q) for k, q in stock.items() if q > 0)
        return
    for w in i.roll_widths:
        for rest in split_rolls(stock.get(w["id"], 0), w["lengthM"]):
            whole = rest == w["lengthM"]
            db.add(StockRolls(
                number=await next_roll(db), item_id=i.id, size_id=w["id"], branch_id=branch_id, length_m=w["lengthM"],
                rest_mp=rest, status="new" if whole else "open", opened_at=None if whole else today(),
            ))
