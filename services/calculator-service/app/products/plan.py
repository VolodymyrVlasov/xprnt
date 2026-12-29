"""The answer of the calculator: the price, the layouts on the sheet or the roll, the values that give no price.
Port of admin-v2 features/constructor/model/plan.ts, with printLimit() of places.ts and pagesRule() of change.ts.
"""
import math
from typing import Any, Literal, Optional

from app.calculation.methods import place_grid, place_on_sheet
from app.calculation.roll_layout import RollParams, roll_layout
from app.calculation.values import Obj, is_number, json_number, number_text
from app.products.defaults import default_values
from app.products.inputs import Built, build_calc, run_built, shirt_cells, shirts_total
from app.products.models import BindingItem, CalcValues, PartParam, PartValues, Product, SheetValue, SourceMachine, Sources
from app.products.params import PLACE_LABEL, SIZE_LABEL, get_param
from app.products.sources import ResolvedOption, SourceIndex, by_id, enabled_items, pick_option, sheet_fits, variant_items

Audience = Literal["admin", "site"]
Json = dict[str, Any]

#: die-cut: the backing contour runs this far outside the sticker
_BACKING_MM = 1
_PRINT_EPS = 0.05

_text = number_text


def _n(v: Any) -> float:
    return v if is_number(v) else 0


def _json(v: Any) -> Any:
    """whole numbers without «.0»"""
    if isinstance(v, dict):
        return {k: _json(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_json(x) for x in v]
    return json_number(v) if is_number(v) else v


# ---------------------------------------------------------------- layouts


def _pieces(p: Product, inp: Json, result: Json, width: float, height: float) -> list[Json]:
    if p.template_key != "booklet":
        return [{"title": None, "material": inp.get("material"), "w": width, "h": height, "fold": False, "result": result}]
    # the same pieces as countPart() of the booklet code
    type = (inp.get("binding") or {}).get("type")
    spread = type == "staple"
    cover_w = width if type == "spring" else width * 2 + _n(result.get("spine"))
    inner = width * 2 if spread else width
    out = []
    for key, title, w in (("cover", "Обкладинка", cover_w), ("block", "Блок", inner)):
        if inp.get(key):
            out.append({"title": title, "material": inp[key]["material"], "w": w, "h": height, "fold": spread, "result": result.get(key)})
    inserts = inp.get("inserts") or []
    results = result.get("inserts")
    for i, x in enumerate(inserts):
        done = results[i] if isinstance(results, list) and i < len(results) else None
        out.append({"title": f"Вставка {i + 1}" if len(inserts) > 1 else "Вставка", "material": x["material"], "w": inner, "h": height, "fold": spread, "result": done})
    return out


def sheet_plans(p: Product, b: Built, result: Optional[Json]) -> list[Json]:
    inp = b.inputs
    bleed, gap = p.tech.bleed_mm, p.tech.gap_mm
    diameter, radius, margin = _n(inp.get("diameter")), _n(inp.get("radius")), _n(inp.get("margin"))
    width = diameter or _n(inp.get("width"))
    height = diameter or _n(inp.get("height"))
    cut = (inp.get("cut") or {}).get("type") if p.template_key == "sticker" else None
    grid = cut == "kiss" and not diameter and not radius
    out = []
    for x in _pieces(p, inp, result or {}, width, height):
        m, w, h = x["material"], x["w"], x["h"]
        # rolls have no sheet to draw
        if not m or not (m["width"] > 0 and m["height"] > 0 and w > 0 and h > 0):
            continue
        if grid:
            at = place_grid(w, h, m["width"], m["height"], bleed, margin, p.tech.rotate)
        else:
            at = place_on_sheet(w + 2 * bleed, h + 2 * bleed, m["width"], m["height"], gap, margin, p.tech.rotate)
        around = 0 if grid else 2 * bleed
        turned = abs(at.w - around - w) > 1e-6
        done = x["result"] if isinstance(x["result"], dict) else {}
        out.append(
            {
                "title": x["title"],
                "sheetW": m["width"],
                "sheetH": m["height"],
                "cols": at.cols,
                "rows": at.rows,
                "itemW": at.w - around,
                "itemH": at.h - around,
                "bleed": bleed,
                "gap": 0 if grid else gap,
                "shape": "round" if diameter else "rounded" if radius else "rect",
                "radius": radius,
                "grid": grid,
                "backing": _BACKING_MM if cut == "die" else 0,
                "fold": ("h" if turned else "v") if x["fold"] else None,
                "perSheet": _n(done.get("perSheet")) or at.cols * at.rows,
                "sheets": _n(done.get("sheets")),
            }
        )
    return out


def roll_plan(p: Product, b: Built, result: Json) -> Optional[Json]:
    """canvas: the pictures with their wrap in rows along the roll, as rollLength() counts them"""
    inp = b.inputs
    m = inp.get("material")
    roll: Optional[RollParams] = m.meta.roll if isinstance(m, Obj) else None
    items = _n(result.get("items"))
    if p.template_key != "canvas" or not roll or not items:
        return None
    wrap = _n(inp.get("wrap")) if inp.get("stretch") is True else 0
    w = _n(inp.get("width")) + 2 * wrap
    h = _n(inp.get("height")) + 2 * wrap
    rows = []
    if p.tech.rotate:
        layout = roll_layout(m["width"], RollParams(side_margin_mm=roll.side_margin_mm), w, h, items)
        if not layout.fits:
            return None
        if layout.rows_b:
            rows.append({"count": layout.rows_b, "perRow": layout.per_row_b, "w": min(w, h), "h": max(w, h)})
        if layout.rows_a:
            rows.append({"count": layout.rows_a, "perRow": layout.per_row_a, "w": max(w, h), "h": min(w, h)})
    else:
        per_row = math.floor((m["width"] - 2 * roll.side_margin_mm) / w) if w > 0 else 0
        if per_row > 0:
            rows.append({"count": math.ceil(items / per_row), "perRow": per_row, "w": w, "h": h})
    if not rows:
        return None
    return {"rollW": m["width"], "wrap": wrap, "rows": rows, "items": items, "meters": _n(result.get("meters"))}


# ---------------------------------------------------------------- wrong values


def _sheet_issue(sheet: Optional[SheetValue], option: Optional[ResolvedOption]) -> Optional[str]:
    """own sheet: inside the limits of the machine, either way round, and of the option length"""
    if not sheet:
        return None
    w, h = sheet.width_mm, sheet.height_mm
    if not (w > 0 and h > 0):
        return "Вкажіть розмір аркуша"
    if not option:
        return None
    m = option.machine
    if not sheet_fits(m, w, h):
        low = f"{_text(m.min_w or 0)} × {_text(m.min_h or 0)}"
        high = " × ".join("∞" if x is None else _text(x) for x in (m.max_w, m.max_h))
        return f"{m.short_name}: аркуш від {low} до {high} мм"
    longest = option.option.max_length_mm
    if longest is not None and max(w, h) > longest:
        return f"{option.key}: довжина аркуша до {_text(longest)} мм"
    return None


def _pages_rule(p: Product, binding: Optional[BindingItem]) -> Optional[tuple[float, float, float]]:
    """pages of the block a binding allows, inside the limits of the «Блок» parameter: min, max, multiple"""
    block = get_param(p, "block")
    if not block or not binding:
        return None
    k = max(1, binding.multiple)
    return math.ceil(max(binding.min_pages, block.pages.min) / k) * k, math.floor(min(binding.max_pages, block.pages.max) / k) * k, k


Limit = tuple[float, float]


def _machine_sides(m: SourceMachine) -> Limit:
    """the largest print of a machine: the short side and the long side; a roll has no end"""
    side = m.margins.left + m.margins.right
    if m.carrier == "roll":
        return (math.inf if m.roll_max_w is None else m.roll_max_w - side), math.inf
    w = (math.inf if m.max_w is None else m.max_w) - side
    h = (math.inf if m.max_h is None else m.max_h) - m.margins.top - m.margins.bottom
    return min(w, h), max(w, h)


def print_limit(p: Product, v: CalcValues, ix: SourceIndex) -> Optional[Limit]:
    """the largest single print on a T-shirt: the chosen printer and the heat press, whichever is smaller"""
    cfg, shirt, places = (get_param(p, k) for k in ("print", "shirt", "places"))
    if not cfg or not shirt or not places:
        return None
    first = next((id for id, q in shirt_cells(v) if q > 0), None)
    items = variant_items(ix, shirt)
    item = ix.item(first) if first is not None else items[0] if items else None
    printer = pick_option(ix, "print", item, cfg, v.print_key, v.machine_id)
    machines = [m for m in (printer.machine if printer else None, ix.machines.get(places.press_id or "")) if m]
    if not machines:
        return None
    # the print may be turned on every machine, so the short sides and the long sides are compared apart
    limits = [_machine_sides(m) for m in machines]
    short, long = sorted((min(x[0] for x in limits), min(x[1] for x in limits)))
    return (short, long) if math.isfinite(short) else None


def value_issues(p: Product, v: CalcValues, ix: SourceIndex) -> list[Json]:
    out: list[Json] = []

    def issue(field: str, message: str, part: Optional[str] = None) -> None:
        out.append({"field": field, **({"part": part} if part else {}), "message": message})

    def between(field: str, label: str, x: float, low: float, high: float, unit: str) -> None:
        if not low <= x <= high:
            issue(field, f"{label}: від {_text(low)} до {_text(high)}{unit}")

    size, s = get_param(p, "size"), v.size
    if size and s:
        for k in ("width", "height", "diameter"):
            f = getattr(size.fields, k)
            if f.enabled:
                between(k, SIZE_LABEL[k], getattr(s, k), f.min, f.max, " мм")
        if size.fields.radius.enabled and size.fields.width.enabled:
            half = min(s.width, s.height) / 2
            if not 0 <= s.radius <= half:
                issue("radius", f"Радіус: не більший за половину меншої сторони ({_text(half)} мм)")
    quantity = get_param(p, "quantity")
    if quantity:
        shirts = get_param(p, "shirt")
        between("quantity", "Футболок" if shirts else "Кількість", shirts_total(v) if shirts else v.quantity or 0, quantity.min, quantity.max, " шт")

    places = get_param(p, "places")
    if places:
        limit = print_limit(p, v, ix)
        prints = v.places or []
        for x in prints:
            if not any(i.enabled and i.key == x.key for i in places.items):
                continue
            several = sum(y.key == x.key for y in prints) > 1
            name = f"{PLACE_LABEL[x.key]} {x.part or 1}" if several else PLACE_LABEL[x.key]
            if not (x.width > 0 and x.height > 0):
                issue("places", f"{name}: вкажіть розмір друку")
            elif limit and not (min(x.width, x.height) <= limit[0] + _PRINT_EPS and max(x.width, x.height) <= limit[1] + _PRINT_EPS):
                most = f"{_text(limit[0])} × {_text(limit[1])} мм" if math.isfinite(limit[1]) else f"{_text(limit[0])} мм завширшки"
                issue("places", f"{name}: одне нанесення до {most}")
    sets = get_param(p, "sets")
    if sets:
        between("sets", "Тираж" if p.template_key == "booklet" else "Комплекти", v.sets or 0, sets.min, sets.max, "")

    # ---- pages of the block
    block = v.parts.block if v.parts else None
    binding = get_param(p, "binding")
    rule = _pages_rule(p, next((i for i in binding.items if i.enabled and i.item_id == v.binding_id), None) if binding else None)
    if block and rule:
        low, high, k = rule
        if not low <= block.pages <= high or block.pages % k != 0:
            issue("pages", f"Сторінок блоку: від {_text(low)} до {_text(high)}, кратно {_text(k)}")

    # ---- own sheets
    material, print_ = get_param(p, "material"), get_param(p, "print")
    if material and print_:
        item = by_id(enabled_items(ix, material.groups), v.material_id)
        message = _sheet_issue(v.sheet, pick_option(ix, "print", item, print_, v.print_key, v.machine_id))
        if message:
            issue("sheet", message)

    def part(path: str, pp: Optional[PartParam], pv: Optional[PartValues]) -> None:
        if pp and pv:
            item = by_id(enabled_items(ix, pp.material.groups), pv.material_id)
            message = _sheet_issue(pv.sheet, pick_option(ix, "print", item, pp.print, pv.print_key, pv.machine_id))
            if message:
                issue("sheet", message, path)

    part("cover", get_param(p, "cover"), v.parts.cover if v.parts else None)
    part("block", get_param(p, "block"), block)
    for i, x in enumerate(v.inserts or []):
        part(f"inserts[{i}]", get_param(p, "insert"), x)

    # ---- a point further from the edge than the middle of the item
    post = get_param(p, "post")
    side = (s.diameter or min(s.width, s.height)) / 2 if s else 0
    for w in v.post or []:
        g = next((x for x in post.groups if x.group_id == w.group_id), None) if post else None
        asked = {o.option_id for o in w.options}
        edge = next((o.edge_mm for o in g.options if o.enabled and o.edge_mm is not None and o.option_id in asked), None) if g else None
        if edge and side and edge > side:
            group = ix.groups.get(w.group_id)
            issue("layout", f"{group.name if group else 'Постобробка'}: відступ {_text(edge)} мм більший за половину виробу")
    return out


# ---------------------------------------------------------------- the answer


def respond(p: Product, chosen: CalcValues, sources: Sources, audience: Audience) -> Json:
    """The site gets no parts of the price."""
    return respond_indexed(p, chosen, SourceIndex(sources), audience)


def respond_indexed(p: Product, chosen: CalcValues, ix: SourceIndex, audience: Audience) -> Json:
    v = chosen.over(default_values(p, ix))
    built = build_calc(p, v, ix)
    issues = value_issues(p, v, ix)
    out = run_built(p, built)
    result = out.result
    sheets = sheet_plans(p, built, result)
    if not issues:
        bad = next((x for x in sheets if x["cols"] * x["rows"] == 0), None)
        if bad:
            issues.append({"field": "layout", "message": f"{bad['title'] or 'Виріб'}: не вміщується на аркуш {_text(bad['sheetW'])} × {_text(bad['sheetH'])} мм"})
        elif out.error:
            issues.append({"field": "layout", "message": out.error.message})
    ok = not issues and result is not None
    roll = roll_plan(p, built, result) if ok else None
    items = _n(result.get("items")) if ok else 0
    sets = 1 if p.template_key == "booklet" else max(1, v.sets if v.sets is not None else 1)
    full = ok and audience == "admin"
    return _json(
        {
            "total": out.total if ok else None,
            "perItem": out.per_item if ok else None,
            "quantity": (items or built.divisor) / sets if ok else None,
            "issues": issues,
            "sheets": sheets,
            "roll": roll,
            "rows": out.rows if full else [],
            "result": result if full else None,
        }
    )
