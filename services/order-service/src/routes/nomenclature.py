"""«Номенклатура». Who has the section reads it, the cost and the multipliers only with «Фінансові дані»; the admin changes it."""
import copy
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.nomenclature import NomGroups, NomItems, NomNodes, NomPrices
from src.models.user import Users
from src.schemas.nomenclature import (
    BulkAssign,
    GroupDetail,
    GroupItem,
    GroupSave,
    ItemDetail,
    ItemInput,
    ItemRow,
    ItemsPage,
    NodeInput,
    NodeOut,
    NodePatch,
    PriceVersion,
    WidthRest,
)
from src.services import nomenclature as nom
from src.services.equipment import all_machines, with_nested
from src.services.nomenclature import dump
from src.services.office import current_fx, suppliers
from src.services.pricing import Fx, amort_per_unit, cost_uah, option_prices, tier_prices
from src.services.rights import has_right, require_right
from src.services.staff import bad, missing, today
from src.utils.sorting import page_of

router = APIRouter(prefix="/nomenclature", tags=["nomenclature"])
can_read = require_right("nomenclature")
admin_only = require_role("admin")
NO_ITEM = "Позицію не знайдено"


# ---------------------------------------------------------------- the tree

def _node(n: NomNodes, count: Optional[int] = None) -> NodeOut:
    return NodeOut(id=n.id, parent_id=n.parent_id, kind=n.kind, name=n.name, description=n.description, order=n.position, count=count)


@router.get("/tree", response_model=list[NodeOut], response_model_exclude_unset=True)
async def tree(db: AsyncSession = Depends(get_db), _: Users = Depends(can_read)):
    counts: dict[uuid.UUID, int] = {}
    for i in await nom.load_items(db):
        counts[i.group_id] = counts.get(i.group_id, 0) + 1
    nodes = (await nom.load_nodes(db)).values()
    return [_node(n, counts.get(n.id, 0) if n.kind == "group" else None) for n in nodes]


def _check_parent(nodes: dict[uuid.UUID, NomNodes], kind: str, parent_id: Optional[uuid.UUID]) -> None:
    parent = nodes.get(parent_id) if parent_id else None
    if parent_id and (not parent or parent.kind != "folder"):
        raise bad("Батьківським може бути лише папка")
    if kind == "group" and not parent:
        raise bad("Група може бути лише в папці")


@router.post("/nodes", response_model=NodeOut, status_code=status.HTTP_201_CREATED)
async def create_node(body: NodeInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    if not body.name:
        raise bad("Вкажіть назву")
    nodes = await nom.load_nodes(db)
    _check_parent(nodes, body.kind, body.parent_id)
    n = NomNodes(id=uuid.uuid4(), kind=body.kind, name=body.name, description="", parent_id=body.parent_id, position=0)
    nom.place(nodes, n, body.parent_id, None)
    db.add(n)
    await db.flush()
    if n.kind == "group":
        versions = [{"from": today().isoformat(), "tiers": nom.first_tiers()}]
        empty = {"print": [], "cut": [], "coatings": []}
        db.add(NomGroups(id=n.id, unit="sheet", tier_versions=versions, finishing=empty))
    await db.commit()
    return _node(n)


@router.patch("/nodes/{id_}", response_model=NodeOut)
async def patch_node(id_: uuid.UUID, body: NodePatch, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    """Rename, move, reorder, the description of a folder."""
    nodes = await nom.load_nodes(db)
    n = nodes.get(id_)
    if not n:
        raise missing("Вузол не знайдено")
    sent = body.model_fields_set
    if "name" in sent:
        if not body.name:
            raise bad("Вкажіть назву")
        n.name = body.name
    if body.description is not None:
        n.description = body.description
    if sent & {"parent_id", "order"}:
        parent_id = body.parent_id if "parent_id" in sent else n.parent_id
        _check_parent(nodes, n.kind, parent_id)
        if parent_id in with_nested(nodes.values(), n.id):
            raise bad("Папку не можна перемістити в саму себе чи у вкладену")
        nom.place(nodes, n, parent_id, body.order)
    await db.commit()
    return _node(n)


# ---------------------------------------------------------------- groups

async def _group_detail(db: AsyncSession, user: Users, g: NomGroups) -> GroupDetail:
    finance = await has_right(db, user, "fin:finance")
    nodes = await nom.load_nodes(db)
    fx = await current_fx(db)
    n = nodes[g.id]
    last = g.tier_versions[-1]
    items = [
        GroupItem(
            id=i.id,
            name=i.name,
            cost_uah=cost_uah(i.cost, i.currency, fx) if finance else None,
            individual=nom.individual_reason(i, last["tiers"]),
            attributes=i.attributes,
        )
        for i in await nom.load_items(db, [g.id])
    ]
    keys = ("id", "unit", "finishing", "roll", "dry_hours", "options", "attributes", "swatches", "sides", "service")
    return GroupDetail(
        **{k: getattr(g, k) for k in keys},
        name=n.name,
        folder_id=n.parent_id,
        description=n.description,
        tiers=last["tiers"] if finance else None,
        price_from=last["from"],
        folder_path=nom.folder_path(nodes, n.parent_id),
        items=items,
        # products join with the constructor
        option_products={o["id"]: [] for o in g.options},
    )


def _check_options(b: GroupSave) -> None:
    names = [o.name.lower() for o in b.options]
    ids = [o.id for o in b.options]
    if "" in names or "" in ids or len(set(names)) != len(names) or len(set(ids)) != len(ids) or not all(o.params for o in b.options):
        raise bad("Перевірте опції групи")


@router.get("/groups/{id_}", response_model=GroupDetail)
async def get_group(id_: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(can_read)):
    g = await db.get(NomGroups, id_)
    if not g:
        raise missing("Групу не знайдено")
    return await _group_detail(db, user, g)


@router.put("/groups/{id_}", response_model=GroupDetail)
async def save_group(id_: uuid.UUID, body: GroupSave, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    g = (await db.execute(select(NomGroups).where(NomGroups.id == id_).with_for_update())).scalar_one_or_none()
    if not g:
        raise missing("Групу не знайдено")
    if not body.name:
        raise bad("Вкажіть назву групи")
    _check_options(body)
    keys = [k.lower() for k in body.attributes]
    if "" in keys or len(set(keys)) != len(keys):
        raise bad("Перевірте характеристики групи")
    nodes = await nom.load_nodes(db)
    n = nodes[g.id]
    if body.folder_id != n.parent_id:
        _check_parent(nodes, "group", body.folder_id)
        nom.place(nodes, n, body.folder_id, None)
    n.name, n.description = body.name, body.description
    every = await nom.load_items(db)
    items = [i for i in every if i.group_id == g.id]
    g.unit, g.dry_hours = body.unit, body.dry_hours
    g.roll = dump(body.roll) if body.unit in ("m2", "mp") else None
    machines = {m.id: m for m in await all_machines(db)}
    g.finishing = nom.clean_finishing(body.finishing, machines, await nom.load_groups(db), every)
    g.options = [o.model_dump(by_alias=True, exclude_none=True) for o in body.options]
    if "attributes" in body.model_fields_set:
        g.attributes = body.attributes
    if "swatches" in body.model_fields_set:
        g.swatches = {k: v for k, v in body.swatches.items() if k in g.attributes}
    if "sides" in body.model_fields_set:
        g.sides = body.sides
    if "service" in body.model_fields_set:
        g.service = body.service
    nom.set_tiers(g, [t.model_dump() for t in body.tiers], body.price_from, not items)
    for i in items:
        if body.apply_to_items:
            i.finishing = None
        if not body.keep_individual:
            i.tiers = None
    await nom.reprice(db, await current_fx(db), items)
    await db.commit()
    return await _group_detail(db, user, g)


# ---------------------------------------------------------------- positions

async def _item_detail(db: AsyncSession, user: Users, i: NomItems) -> ItemDetail:
    finance = await has_right(db, user, "fin:finance")
    g = await db.get(NomGroups, i.group_id)
    fx = await current_fx(db)
    q = select(NomPrices).where(NomPrices.item_id == i.id).order_by(NomPrices.from_.desc())
    history = [
        PriceVersion(
            from_=p.from_,
            cost={"value": p.cost, "currency": p.currency} if finance else None,
            cost_uah=p.cost_uah if finance else None,
            prices=p.prices,
        )
        for p in (await db.execute(q)).scalars()
    ]
    keys = [k for k in ItemInput.model_fields if k not in ("cost", "tiers")]
    return ItemDetail(
        **{k: getattr(i, k) for k in keys},
        id=i.id,
        cost={"value": i.cost, "currency": i.currency} if finance else None,
        tiers=i.tiers if finance else None,
        prices=tier_prices(cost_uah(i.cost, i.currency, fx), nom.tiers_of(i, g, today())),
        individual=bool(i.tiers),
        price_history=history,
    )


def _row(i: NomItems, g: NomGroups, group_name: str, supplier: Optional[str], shorts: dict[str, str], fx: Fx, finance: bool) -> ItemRow:
    day = today()
    f = nom.finishing_of(i, g)
    cost = cost_uah(i.cost, i.currency, fx)
    on = [b for b in [*f["print"], *f["cut"]] if b["modes"]]
    if i.carrier == "roll":
        size = ", ".join(f"{w['width']:g} мм" for w in i.roll_widths)
    else:
        s = next((s for s in i.sizes[:1] if s["w"]), None)
        size = f"{s['w']:g} × {s['h']:g}" if s else ""
    return ItemRow(
        **{k: getattr(i, k) for k in ("id", "article", "name", "short_name", "group_id", "supplier_id", "carrier", "under_order")},
        group_name=group_name,
        supplier_name=supplier,
        cost={"value": i.cost, "currency": i.currency} if finance else None,
        cost_uah=cost if finance else None,
        prices=tier_prices(cost, nom.tiers_of(i, g, day)),
        individual=bool(i.tiers),
        equipment=[shorts.get(b["equipmentId"], "") for b in on],
        print_defaults={b["equipmentId"]: b["modes"][0] for b in f["print"] if b["modes"]},
        stock=nom.stock_of(i),
        stock_by_width=[WidthRest(width=w["width"], rest_mp=w["restMp"]) for w in i.roll_widths],
        format=size,
        scheduled=not i.tiers and bool(nom.planned(g, day)),
    )


@router.get("/items", response_model=ItemsPage)
async def list_items(
    groupId: str = "",
    folderId: str = "",
    q: str = "",
    equipment: str = "",
    supplier: str = "",
    carrier: str = "",
    stock: str = "",
    stockBelow: Optional[float] = None,
    indiv: bool = False,
    marginBelow: Optional[float] = None,
    scheduled: bool = False,
    tab: str = "all",
    cursor: str = Query("0", max_length=9),
    limit: int = Query(50, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    user: Users = Depends(can_read),
):
    finance = await has_right(db, user, "fin:finance")
    nodes = await nom.load_nodes(db)
    groups = await nom.load_groups(db)
    fx = await current_fx(db)
    inside = set(groups)
    if groupId:
        inside = {g for g in groups if str(g) == groupId}
    elif folderId:
        start = next((n for n in nodes if str(n) == folderId), None)
        inside &= with_nested(nodes.values(), start) if start else set()
    items = await nom.load_items(db, inside)
    text = q.strip().lower()
    if len(text) >= 2:
        items = [i for i in items if any(text in x.lower() for x in (i.name, i.short_name, i.article, str(i.id)))]
    if equipment:
        wanted = set(equipment.split(","))

        def fits(i: NomItems) -> bool:
            f = nom.finishing_of(i, groups[i.group_id])
            ids = {b["equipmentId"] for b in [*f["print"], *f["cut"]] if b["modes"]}
            return bool(ids & wanted) or ("none" in wanted and not ids)

        items = [i for i in items if fits(i)]
    if supplier:
        items = [i for i in items if i.supplier_id in supplier.split(",")]
    if carrier:
        items = [i for i in items if i.carrier in carrier.split(",")]
    if stock in ("some", "zero"):
        items = [i for i in items if (nom.stock_of(i) > 0) == (stock == "some")]
    if stockBelow and stockBelow > 0:
        items = [i for i in items if nom.stock_of(i) < stockBelow]
    if indiv:
        items = [i for i in items if i.tiers]
    day = today()
    if marginBelow and marginBelow > 0 and finance:

        def poor(i: NomItems) -> bool:
            cost = cost_uah(i.cost, i.currency, fx)
            price = tier_prices(cost, nom.tiers_of(i, groups[i.group_id], day))[0]
            return price > 0 and (price - cost) / price * 100 < marginBelow

        items = [i for i in items if poor(i)]
    if scheduled:
        items = [i for i in items if not i.tiers and nom.planned(groups[i.group_id], day)]
    tabs = {
        "in_stock": [i for i in items if nom.stock_of(i) > 0],
        "none": [i for i in items if nom.stock_of(i) == 0 and not i.under_order],
        "under_order": [i for i in items if i.under_order],
    }
    rows = tabs.get(tab, items)
    page, after = page_of(rows, cursor, limit)
    names = {s.id: s.name for s in await suppliers(db)}
    shorts = {str(m.id): m.short_name or m.name for m in await all_machines(db)}
    return ItemsPage(
        total=len(rows),
        items=[_row(i, groups[i.group_id], nodes[i.group_id].name, names.get(i.supplier_id), shorts, fx, finance) for i in page],
        next_cursor=after,
        counts={"all": len(items), **{k: len(v) for k, v in tabs.items()}},
    )


async def _fill(db: AsyncSession, i: NomItems, b: ItemInput, new: bool) -> None:
    if not b.name:
        raise bad("Вкажіть назву")
    g = await db.get(NomGroups, b.group_id)
    if not g:
        raise bad("Виберіть групу")
    if b.supplier_id and b.supplier_id not in {s.id for s in await suppliers(db)}:
        raise bad("Постачальника не знайдено")
    if b.carrier == "roll" and not all(w.width > 0 and w.length_m > 0 for w in b.roll_widths):
        raise bad("Вкажіть ширину й довжину рулону")
    keys = [x for x in ItemInput.model_fields if x not in ("cost", "tiers", "finishing", "roll", "cup", "sizes", "roll_widths")]
    for k in keys:
        setattr(i, k, getattr(b, k))
    i.supplier_id = b.supplier_id or None
    i.attributes = {k: v for k, v in b.attributes.items() if v}
    # the material of the client costs nothing
    i.cost, i.currency = 0 if b.customer_owned else b.cost.value, b.cost.currency
    i.tiers = [t.model_dump() for t in b.tiers] if b.tiers else None
    i.roll, i.cup = dump(b.roll), dump(b.cup)
    if b.finishing:
        machines = {m.id: m for m in await all_machines(db)}
        i.finishing = nom.clean_finishing(b.finishing, machines, await nom.load_groups(db), await nom.load_items(db))
    else:
        i.finishing = None
    # the balance of what is already saved changes only by documents
    sheets = {s["id"]: s["stock"] for s in i.sizes or []}
    rolls = {w["id"]: w["restMp"] for w in i.roll_widths or []}
    i.sizes = [{**dump(s), "stock": s.stock if new else sheets.get(s.id, 0)} for s in b.sizes]
    i.roll_widths = [{**dump(w), "restMp": w.rest_mp if new else rolls.get(w.id, 0)} for w in b.roll_widths]


@router.post("/items", response_model=ItemDetail, status_code=status.HTTP_201_CREATED)
async def create_item(body: ItemInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    i = NomItems()
    await _fill(db, i, body, new=True)
    db.add(i)
    await db.flush()
    await nom.reprice(db, await current_fx(db), [i])
    await db.commit()
    return await _item_detail(db, user, i)


@router.post("/items/bulk-assign")
async def bulk_assign(body: BulkAssign, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    """The data are written into every position, nothing is kept in the group."""
    groups = await nom.load_groups(db)
    items = await nom.load_items(db)
    machines = {m.id: m for m in await all_machines(db)}
    changed = 0
    for i in items:
        if i.id not in body.item_ids:
            continue
        was = nom.finishing_of(i, groups[i.group_id])
        f = nom.clean_finishing(nom.assign(was, body, machines, items), machines, groups, items)
        touched = f != was
        if touched:
            i.finishing = f
        if body.dry.action == "replace" and i.dry_hours != body.dry.hours:
            i.dry_hours = body.dry.hours
            touched = True
        changed += touched
    await db.commit()
    return {"changed": changed}


async def _item(db: AsyncSession, id_: int, lock: bool = False) -> NomItems:
    q = select(NomItems).where(NomItems.id == id_)
    i = (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
    if not i:
        raise missing(NO_ITEM)
    return i


@router.post("/items/{id_}/duplicate", response_model=ItemDetail, status_code=status.HTTP_201_CREATED)
async def duplicate_item(id_: int, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    src = await _item(db, id_)
    own = {"id", "name", "baf_code", "created_at", "updated_at"}
    values = {a.key: copy.deepcopy(getattr(src, a.key)) for a in NomItems.__mapper__.column_attrs if a.key not in own}
    i = NomItems(**values, name=f"{src.name} (копія)")
    i.sizes = [{**s, "stock": 0} for s in i.sizes]
    i.roll_widths = [{**w, "restMp": 0} for w in i.roll_widths]
    db.add(i)
    await db.flush()
    await nom.reprice(db, await current_fx(db), [i])
    await db.commit()
    return await _item_detail(db, user, i)


@router.get("/items/{id_}", response_model=ItemDetail)
async def get_item(id_: int, db: AsyncSession = Depends(get_db), user: Users = Depends(can_read)):
    return await _item_detail(db, user, await _item(db, id_))


@router.put("/items/{id_}", response_model=ItemDetail)
async def save_item(id_: int, body: ItemInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    i = await _item(db, id_, lock=True)
    await _fill(db, i, body, new=False)
    await nom.reprice(db, await current_fx(db), [i])
    await db.commit()
    return await _item_detail(db, user, i)


# ---------------------------------------------------------------- what waits for other steps

@router.get("/items/{id_}/rolls")
@router.get("/items/{id_}/movements")
async def no_documents(id_: int, db: AsyncSession = Depends(get_db), _: Users = Depends(can_read)):
    """Rolls and movements come from the documents of «Склад», which is still a part of the prototype."""
    await _item(db, id_)
    return []


@router.get("/mode-usage")
async def mode_usage(_: Users = Depends(can_read)):
    """Products that use an option of a machine: joins with the constructor."""
    return []


@router.get("/sources")
async def sources(db: AsyncSession = Depends(get_db), _: Users = Depends(require_right("products"))):
    """What calculator-service takes as `sources`: groups, positions and machines with prices, without any cost."""
    nodes = await nom.load_nodes(db)
    groups = await nom.load_groups(db)
    fx = await current_fx(db)
    day = today()

    def machine(e) -> dict:
        amort = amort_per_unit(e.amort_cost, e.amort_units, e.amort_currency, fx)
        return {
            "id": str(e.id), "name": e.name, "shortName": e.short_name, "carrier": e.carrier,
            "minW": e.min_w, "minH": e.min_h, "maxW": e.max_w, "maxH": e.max_h,
            "rollMinW": e.roll_min_w, "rollMaxW": e.roll_max_w,
            "margins": e.margins, "lengthUnits": e.length_units, "unit": e.unit, "status": e.status,
            "options": [
                {
                    **{k: o[k] for k in ("id", "name", "required", "toggleable", "maxLengthMm", "cutType")},
                    "sides": o["sides"] or 1, "minUnits": o["minUnits"] or 0, "prices": option_prices(o, amort, fx),
                }
                for o in e.options
            ],
        }

    return {
        "folders": [
            {"id": str(n.id), "name": n.name, "parentId": str(n.parent_id) if n.parent_id else None}
            for n in nodes.values() if n.kind == "folder"
        ],
        "groups": [
            {
                "id": str(g.id), "name": n.name, "folderId": str(n.parent_id), "path": nom.folder_path(nodes, n.parent_id),
                "unit": g.unit, "finishing": g.finishing, "roll": g.roll, "attributes": g.attributes,
                "swatches": g.swatches, "sides": g.sides, "options": g.options,
            }
            for n in nodes.values() if n.kind == "group" and (g := groups[n.id])
        ],
        "items": [
            {
                "id": i.id, "name": i.name, "groupId": str(i.group_id), "carrier": i.carrier,
                "sizes": [{"w": s["w"], "h": s["h"]} for s in i.sizes if s["w"] > 0 and s["h"] > 0],
                "rollWidths": [{"width": w["width"], "lengthM": w["lengthM"]} for w in i.roll_widths],
                "stock": nom.stock_of(i), "reserve": 0, "thickness": i.thickness, "attributes": i.attributes,
                "cup": i.cup, "finishing": i.finishing, "roll": i.roll, "customerOwned": i.customer_owned,
                "prices": tier_prices(cost_uah(i.cost, i.currency, fx), nom.tiers_of(i, groups[i.group_id], day)),
            }
            for i in await nom.load_items(db)
        ],
        "machines": [machine(e) for e in await all_machines(db)],
    }
