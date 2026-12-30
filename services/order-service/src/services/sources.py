"""What a calculation refers to: the nomenclature and the equipment with their sale prices, without any cost."""
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from src.services import nomenclature as nom
from src.services.equipment import all_machines
from src.services.office import current_fx
from src.services.pricing import amort_per_unit, cost_uah, option_prices, tier_prices
from src.services.staff import today
from src.services.stock import for_calculator


async def build_sources(db: AsyncSession) -> dict[str, Any]:
    """`Sources` of calculator-service and of admin-v2."""
    nodes = await nom.load_nodes(db)
    groups = await nom.load_groups(db)
    fx = await current_fx(db)
    day = today()
    stock, reserve = await for_calculator(db)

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
                "id": i.id, "name": i.name, "article": i.article, "groupId": str(i.group_id), "carrier": i.carrier,
                "sizes": [{"w": s["w"], "h": s["h"]} for s in i.sizes if s["w"] > 0 and s["h"] > 0],
                "rollWidths": [{"width": w["width"], "lengthM": w["lengthM"]} for w in i.roll_widths],
                "stock": stock.get(i.id, 0), "reserve": reserve.get(i.id, 0), "thickness": i.thickness, "attributes": i.attributes,
                "cup": i.cup, "finishing": i.finishing, "roll": i.roll, "customerOwned": i.customer_owned,
                "prices": tier_prices(cost_uah(i.cost, i.currency, fx), nom.tiers_of(i, groups[i.group_id], day)),
            }
            for i in await nom.load_items(db)
        ],
        "machines": [machine(e) for e in await all_machines(db)],
    }
