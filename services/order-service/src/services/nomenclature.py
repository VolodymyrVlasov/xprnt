"""Rules of «Номенклатура»: the tree, the tiers with their dates, the bindings of machines and coatings, the prices."""
import copy
import uuid
from datetime import date
from typing import Any, Iterable, Mapping, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.equipment import Equipment
from src.models.nomenclature import NomGroups, NomItems, NomNodes, NomPrices
from src.schemas.nomenclature import BulkAssign, Finishing
from src.services.pricing import TIERS, Fx, cost_uah, tier_prices
from src.services.staff import today

Groups = Mapping[uuid.UUID, NomGroups]


def first_tiers() -> list[dict]:
    """what a new group starts with, the same as the form of the panel"""
    mult = [4.1, 3.1, 2.1, 1.8, 1.8, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3]
    return [{"mult": m, "round": 1 if i else 5} for i, m in enumerate(mult)]


# ---------------------------------------------------------------- loading

async def load_nodes(db: AsyncSession) -> dict[uuid.UUID, NomNodes]:
    q = select(NomNodes).order_by(NomNodes.position, NomNodes.created_at)
    return {n.id: n for n in (await db.execute(q)).scalars()}


async def load_groups(db: AsyncSession) -> dict[uuid.UUID, NomGroups]:
    return {g.id: g for g in (await db.execute(select(NomGroups))).scalars()}


async def load_items(db: AsyncSession, group_ids: Optional[Iterable[uuid.UUID]] = None) -> list[NomItems]:
    q = select(NomItems).order_by(NomItems.id)
    if group_ids is not None:
        q = q.where(NomItems.group_id.in_(set(group_ids)))
    return list((await db.execute(q)).scalars())


def children(nodes: Mapping[uuid.UUID, NomNodes], parent_id: Optional[uuid.UUID]) -> list[NomNodes]:
    return sorted((n for n in nodes.values() if n.parent_id == parent_id), key=lambda n: n.position)


def place(nodes: Mapping[uuid.UUID, NomNodes], node: NomNodes, parent_id: Optional[uuid.UUID], order: Optional[int]) -> None:
    """Puts the node at `order` among its siblings and numbers them again."""
    node.parent_id = parent_id
    siblings = [n for n in children(nodes, parent_id) if n.id != node.id]
    at = len(siblings) if order is None else max(0, min(len(siblings), order))
    for i, n in enumerate([*siblings[:at], node, *siblings[at:]]):
        n.position = i


def folder_path(nodes: Mapping[uuid.UUID, NomNodes], folder_id: Optional[uuid.UUID]) -> str:
    parts: list[str] = []
    node = nodes.get(folder_id) if folder_id else None
    while node:
        parts.insert(0, node.name)
        node = nodes.get(node.parent_id) if node.parent_id else None
    return " / ".join(parts)


# ---------------------------------------------------------------- tiers and prices

def tiers_at(g: NomGroups, day: date) -> list[dict]:
    """The tiers in force; a group whose first ones are still ahead uses them at once."""
    now = [v for v in g.tier_versions if v["from"] <= day.isoformat()]
    return (now[-1] if now else g.tier_versions[0])["tiers"]


def tiers_of(i: NomItems, g: NomGroups, day: date) -> list[dict]:
    return i.tiers or tiers_at(g, day)


def planned(g: NomGroups, day: date) -> list[dict]:
    """versions that start later"""
    now, later = [], []
    for v in g.tier_versions:
        (later if v["from"] > day.isoformat() else now).append(v)
    return later if now else later[1:]


def set_tiers(g: NomGroups, tiers: list[dict], start: date, empty: bool) -> None:
    """«Вартість діє з»: new tiers replace the planned ones. The past cannot be changed, so an old date means today."""
    day = today()
    now = [v for v in g.tier_versions if v["from"] <= day.isoformat()]
    if empty:
        g.tier_versions = [{"from": start.isoformat(), "tiers": tiers}]
    elif now and now[-1]["tiers"] == tiers:
        g.tier_versions = now
    else:
        from_ = max(start, day).isoformat()
        g.tier_versions = [*(v for v in now if v["from"] < from_), {"from": from_, "tiers": tiers}]


async def reprice(db: AsyncSession, fx: Fx, items: Optional[list[NomItems]] = None) -> None:
    """Writes today's prices and the planned ones into the history. Call it after any change of a cost, tiers or rates."""
    await db.flush()
    if items is None:
        items = await load_items(db)
    if not items:
        return
    groups = await load_groups(db)
    day = today()
    known: dict[int, list[NomPrices]] = {i.id: [] for i in items}
    q = select(NomPrices).where(NomPrices.item_id.in_(known)).order_by(NomPrices.from_)
    for p in (await db.execute(q)).scalars():
        known[p.item_id].append(p)
    for i in items:
        g = groups[i.group_id]
        cost = cost_uah(i.cost, i.currency, fx)
        dates = {day: tiers_of(i, g, day)}
        if not i.tiers:
            dates |= {date.fromisoformat(v["from"]): v["tiers"] for v in planned(g, day)}
        rows = {p.from_: p for p in known[i.id]}
        for from_, p in rows.items():
            if from_ > day and from_ not in dates:
                await db.delete(p)
        last: Optional[NomPrices] = next((p for p in reversed(known[i.id]) if p.from_ <= day), None)
        for from_, tiers in dates.items():
            values = {"cost": i.cost, "currency": i.currency, "cost_uah": cost, "prices": tier_prices(cost, tiers)}
            p = last if from_ == day else rows.get(from_)
            if p and all(getattr(p, k) == v for k, v in values.items()):
                continue
            if p and p.from_ == from_:
                for k, v in values.items():
                    setattr(p, k, v)
            else:
                db.add(NomPrices(item_id=i.id, from_=from_, **values))
    await db.flush()


# ---------------------------------------------------------------- finishing

def finishing_of(i: NomItems, g: NomGroups) -> dict:
    return i.finishing or g.finishing


def clean_finishing(
    f: Finishing | dict, machines: Mapping[uuid.UUID, Equipment], groups: Groups, items: Iterable[NomItems]
) -> dict:
    """Only what exists: machines with their options, coating groups with their positions."""
    f = f if isinstance(f, Finishing) else Finishing(**f)
    options = {str(m.id): {o["id"] for o in m.options} for m in machines.values()}
    coatings: dict[str, set[int]] = {str(g): set() for g in groups}
    for i in items:
        coatings[str(i.group_id)].add(i.id)

    def machines_of(rows: list) -> list[dict]:
        found = {b.equipment_id: b.modes for b in reversed(rows) if b.equipment_id in options}
        ids = dict.fromkeys(b.equipment_id for b in rows if b.equipment_id in found)
        return [{"equipmentId": e, "modes": [m for m in dict.fromkeys(found[e]) if m in options[e]]} for e in ids]

    seen: dict[str, list[int]] = {}
    for c in f.coatings:
        if c.group_id in coatings:
            seen.setdefault(c.group_id, [v for v in dict.fromkeys(c.variants) if v in coatings[c.group_id]])
    return {
        "print": machines_of(f.print),
        "cut": machines_of(f.cut),
        "coatings": [{"groupId": g, "variants": v} for g, v in seen.items()],
    }


def uses_option(f: Optional[dict], equipment_id: str, option_id: str) -> bool:
    return bool(f) and any(b["equipmentId"] == equipment_id and option_id in b["modes"] for b in [*f["print"], *f["cut"]])


async def drop_options(db: AsyncSession, equipment_id: str, option_ids: set[str]) -> None:
    """A deleted option disappears from every group and position."""
    for x in [*(await load_groups(db)).values(), *await load_items(db)]:
        if any(uses_option(x.finishing, equipment_id, o) for o in option_ids):
            f = copy.deepcopy(x.finishing)
            for b in [*f["print"], *f["cut"]]:
                if b["equipmentId"] == equipment_id:
                    b["modes"] = [m for m in b["modes"] if m not in option_ids]
            x.finishing = f


def _bind(now: list[dict], action: str, change: list[dict]) -> list[dict]:
    if action == "replace":
        return copy.deepcopy(change)
    if action == "remove":
        gone = {b["equipmentId"] for b in change}
        return [b for b in now if b["equipmentId"] not in gone]
    out = copy.deepcopy(now)
    if action == "add":
        for n in change:
            b = next((x for x in out if x["equipmentId"] == n["equipmentId"]), None)
            if b:
                b["modes"] = list(dict.fromkeys([*b["modes"], *n["modes"]]))
            else:
                out.append(copy.deepcopy(n))
    return out


def assign(f: dict, b: BulkAssign, machines: Mapping[uuid.UUID, Equipment], items: list[NomItems]) -> dict:
    """«Масове призначення» for one position."""
    f = copy.deepcopy(f)
    if b.print.action != "keep":
        first = {str(m.id): [o["id"] for o in m.options[:1]] for m in machines.values()}
        now = {x["equipmentId"]: x["modes"] for x in f["print"]}
        change = [{"equipmentId": e, "modes": now.get(e, first.get(e, []))} for e in b.print.equipment_ids]
        f["print"] = _bind(f["print"], b.print.action, change)
    if b.modes.action != "keep":
        for x in f["print"]:
            if x["equipmentId"] != b.modes.equipment_id:
                continue
            chosen = b.modes.modes
            if b.modes.action == "replace":
                x["modes"] = list(chosen)
            elif b.modes.action == "add":
                x["modes"] = list(dict.fromkeys([*x["modes"], *chosen]))
            else:
                x["modes"] = [m for m in x["modes"] if m not in chosen]
            if b.modes.default_mode in x["modes"]:
                x["modes"] = list(dict.fromkeys([b.modes.default_mode, *x["modes"]]))
    if b.cut.action != "keep":
        f["cut"] = _bind(f["cut"], b.cut.action, [x.model_dump(by_alias=True) for x in b.cut.bindings])
    if b.coatings.action != "keep":
        ids = b.coatings.group_ids
        change = [{"groupId": g, "variants": [i.id for i in items if str(i.group_id) == g]} for g in ids]
        if b.coatings.action == "replace":
            f["coatings"] = change
        elif b.coatings.action == "remove":
            f["coatings"] = [c for c in f["coatings"] if c["groupId"] not in ids]
        else:
            has = {c["groupId"] for c in f["coatings"]}
            f["coatings"] += [c for c in change if c["groupId"] not in has]
    return f


# ---------------------------------------------------------------- stock

def stock_of(i: NomItems) -> float:
    """the opening balance, until «Склад» counts the documents"""
    if i.carrier == "roll":
        return round(sum(w["restMp"] for w in i.roll_widths), 2)
    return sum(s["stock"] for s in i.sizes)


def individual_reason(i: NomItems, g_tiers: list[dict]) -> Optional[str]:
    if not i.tiers:
        return None
    other = [k for k, (a, b) in enumerate(zip(i.tiers, g_tiers)) if a["round"] != b["round"]]
    if other and all(a["mult"] == b["mult"] for a, b in zip(i.tiers, g_tiers)):
        return f"заокруглення {TIERS[other[0]]}+ — {i.tiers[other[0]]['round']:g} ₴"
    return "індивідуальні множники"


def dump(x: Any) -> Any:
    return x.model_dump(by_alias=True) if x is not None else None
