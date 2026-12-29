"""From a product and the picked values to one calculation: the variables of the code, the prices of the
result, the forbidden names. Port of buildCalc() of admin-v2 features/constructor/model/inputs.ts.
"""
import re
from dataclasses import dataclass
from typing import Any, Optional

from app.calculation.interpreter import RunOptions
from app.calculation.methods import METHOD_NAMES, Meta, real_methods
from app.calculation.pricing import Priceable, PriceGroup, PriceGroups, PriceList, PriceMap
from app.calculation.roll_layout import RollParams
from app.calculation.run import CalcOutput, calculate
from app.calculation.values import Obj, js_round
from app.products.models import CalcValues, CoatingConfig, PartParam, PartValues, Product, SheetValue, SourceItem
from app.products.params import ALL_VARS, PARAM_LABEL, PARAM_VARS, SIZE_LABEL, get_param
from app.products.sources import ResolvedOption, SourceIndex, available_coatings, by_id, coating_sides, enabled_items, pick_option, variant_items


@dataclass
class Built:
    inputs: dict[str, Any]
    prices: PriceMap
    forbidden: dict[str, str]
    divisor: float


def shirt_cells(v: CalcValues) -> list[tuple[int, float]]:
    """cells of the size table by item id, as JavaScript walks the integer keys of an object"""
    return sorted(v.shirt.cells.items()) if v.shirt else []


def shirts_total(v: CalcValues) -> float:
    return sum(q for _, q in shirt_cells(v))


def _code_names(code: str) -> set[str]:
    """identifiers of the code without comments and strings"""
    code = re.sub(r"/\*.*?\*/", " ", code, flags=re.S)
    code = re.sub(r"//[^\n]*", " ", code)
    code = re.sub(r"([\"'`])(?:\\.|(?!\1).)*\1", " ", code)
    return set(re.findall(r"[A-Za-z_$][\w$]*", code, flags=re.A))


class _Builder:
    def __init__(self, p: Product, v: CalcValues, ix: SourceIndex):
        self.p = p
        self.v = v
        self.ix = ix
        self.inputs: dict[str, Any] = {}
        self.prices: PriceMap = {}
        self.forbidden: dict[str, str] = {}

    # ---- what the code sees and what the system prices

    def item_obj(self, item: Optional[SourceItem], fit_w: float = 0, fit_h: float = 0, own: Optional[SheetValue] = None) -> Optional[Obj]:
        """a nomenclature item; a roll material gives the first roll by priority that fits the product"""
        if not item:
            return None
        width = item.sizes[0].w if item.sizes else 0
        height = item.sizes[0].h if item.sizes else 0
        if item.carrier == "sheet" and own:
            # an own sheet replaces the size of the material: the layout, sheets and clicks follow it
            width, height = own.width_mm, own.height_mm
        roll = None
        if item.carrier == "roll" and item.roll_widths:
            group = self.ix.groups.get(item.group_id)
            waste = item.roll or (group.roll if group else None)
            side = waste.side_margin_mm if waste else 0
            short = min(fit_w, fit_h)
            chosen = next((r for r in item.roll_widths if r.width - 2 * side >= short), item.roll_widths[-1])
            width, height = chosen.width, 0
            roll = RollParams(side, waste.layout_margin_mm, waste.load_mm, waste.roll_waste_mm, chosen.length_m) if waste else RollParams(length_m=chosen.length_m)
        return Obj(id=item.id, name=item.name, width=width, height=height, thickness=item.thickness or 0, meta=Meta(roll=roll, prices=item.prices))

    def item_price(self, item: Optional[SourceItem], label: Optional[str] = None) -> Optional[Priceable]:
        if not item:
            return None
        return Priceable(label or item.name, self.ix.unit_of(item), item.prices, item_id=item.id, op=f"nom:{item.group_id}")

    def add_item(self, name: str, item: Optional[SourceItem], *size: Any) -> None:
        self.inputs[name] = self.item_obj(item, *size)
        self.prices[name] = self.item_price(item)

    @staticmethod
    def option_obj(o: Optional[ResolvedOption]) -> Optional[Obj]:
        if not o:
            return None
        meta = Meta(length_units=[(u.max_length_mm, u.units) for u in o.machine.length_units], prices=o.option.prices)
        return Obj(id=o.key, name=o.key, sides=o.option.sides, isRoll=o.machine.carrier == "roll", minUnits=o.option.min_units, type=o.option.cut_type or "", meta=meta)

    @staticmethod
    def option_price(o: Optional[ResolvedOption]) -> Optional[Priceable]:
        if not o:
            return None
        return Priceable(f"{o.key} · {o.machine.short_name}", o.machine.unit, o.option.prices, op=f"eq:{o.machine.id}/{o.option.id}")

    # ---- groups of parameters

    def size(self) -> tuple[float, float]:
        """the variables of the size; returns the size a roll must fit"""
        p, inputs = self.p, self.inputs
        size = get_param(p, "size")
        if size:
            on = {k: getattr(size.fields, k).enabled for k in SIZE_LABEL}
            for k in SIZE_LABEL:
                inputs[k] = getattr(self.v.size, k) if on[k] and self.v.size else 0
            # a disabled field used by the code is an error, unless the code also uses its enabled alternative
            # (width and height or diameter: the templates handle both shapes); radius 0 means «no rounding»
            names = _code_names(p.calculation.code)
            rect = on["width"] and on["height"] and {"width", "height"} <= names
            round_ = on["diameter"] and "diameter" in names
            for k, covered in (("width", round_), ("height", round_), ("diameter", rect)):
                if not on[k] and not covered:
                    self.forbidden[k] = f"Поле «{SIZE_LABEL[k]}» ({k}) вимкнено в параметрі «Розмір»"
        stretch = get_param(p, "stretch")
        extra = 2 * p.tech.bleed_mm + (2 * stretch.wrap_mm if stretch and self.v.stretch else 0)
        diameter = inputs.get("diameter")
        return diameter or inputs.get("width", 0) + extra, diameter or inputs.get("height", 0) + extra

    def coatings(self, item: Optional[SourceItem], cfg: Optional[CoatingConfig], front_id: Optional[int], back_id: Optional[int]) -> tuple[dict[str, Any], PriceMap]:
        """front and back: a one-sided coating has no back, a locked pair is the same coating"""
        coats = available_coatings(self.ix, item, cfg)
        front = by_id(coats, front_id)
        back = front
        if front and coating_sides(self.ix, front) < 2:
            back = None
        elif front and cfg and cfg.allow_different_sides:
            back = by_id((c for c in coats if c.group_id == front.group_id), back_id) or front
        front_obj = self.item_obj(front)
        return (
            {"coatingFront": front_obj, "coatingBack": front_obj if back is front else self.item_obj(back)},
            {"coatingFront": self.item_price(front), "coatingBack": self.item_price(back)},
        )

    def paper(self, fit: tuple[float, float]) -> bool:
        """material, print, cut, coating, margins; returns whether a print is chosen for the whole product"""
        p, v, ix = self.p, self.v, self.ix
        material = get_param(p, "material")
        item = by_id(enabled_items(ix, material.groups), v.material_id) if material else None
        if material:
            self.add_item("material", item, *fit, v.sheet)
        shirt = get_param(p, "shirt")
        printed = item
        if not printed and shirt:
            shirts = variant_items(ix, shirt)
            cells = v.shirt.cells if v.shirt else {}
            printed = next((i for i in shirts if i.id in cells), shirts[0] if shirts else None)
        print_ = get_param(p, "print")
        option = pick_option(ix, "print", printed, print_, v.print_key, v.machine_id) if print_ else None
        if print_:
            self.inputs["print"] = self.option_obj(option)
            self.prices["print"] = self.option_price(option)
        cut = get_param(p, "cut")
        if cut:
            chosen = pick_option(ix, "cut", item, cut, v.cut_key)
            self.inputs["cut"] = self.option_obj(chosen)
            self.prices["cut"] = self.option_price(chosen)
        coating = get_param(p, "coating")
        if coating:
            objects, prices = self.coatings(item, coating, v.coating_front_id, v.coating_back_id)
            self.inputs.update(objects)
            self.prices.update(prices)
        self.inputs.update(margin=_margin(option) if option else 0, bleed=p.tech.bleed_mm, gap=p.tech.gap_mm, makeready=p.tech.makeready)
        return option is not None

    def works(self, kind: str) -> None:
        param = get_param(self.p, kind)
        if not param:
            return
        rows: list[Obj] = []
        prices: list[Priceable] = []
        for chosen in getattr(self.v, kind) or []:
            g = next((x for x in param.groups if x.group_id == chosen.group_id), None)
            item = by_id(enabled_items(self.ix, [g]), chosen.item_id) if g else None
            if not g or not item:
                continue
            count = js_round(chosen.count or 1) if g.ask_count else 1
            count = max(1, min(count, g.max_count) if g.max_count else count)
            rows.append(Obj(id=item.id, name=item.name, count=count, per=g.per))
            group = self.ix.groups.get(g.group_id)
            prices.append(self.item_price(item, f"{group.name if group else ''} · {item.name}"))  # type: ignore[arg-type]
        self.inputs[kind] = rows
        self.prices[kind] = PriceList(prices)

    def part(self, pp: PartParam, pv: PartValues, whole_print: bool) -> tuple[Obj, PriceGroup]:
        """cover, block or insert of a booklet"""
        item = by_id(enabled_items(self.ix, pp.material.groups), pv.material_id)
        option = pick_option(self.ix, "print", item, pp.print, pv.print_key, pv.machine_id)
        if option and not whole_print:
            self.inputs["margin"] = max(self.inputs["margin"], _margin(option))
        objects, prices = self.coatings(item, pp.coating, pv.coating_front_id, pv.coating_back_id)
        part = Obj(pages=pv.pages, material=self.item_obj(item, 0, 0, pv.sheet), print=self.option_obj(option), **objects)
        return part, PriceGroup({"material": self.item_price(item), "print": self.option_price(option), **prices})

    def booklet(self, whole_print: bool) -> None:
        for k in ("cover", "block"):
            pp = get_param(self.p, k)
            if not pp:
                continue
            pv = getattr(self.v.parts, k) if self.v.parts else None
            self.inputs[k], self.prices[k] = None, None
            if pv and (pv.enabled or not pp.optional):
                self.inputs[k], self.prices[k] = self.part(pp, pv, whole_print)
        insert = get_param(self.p, "insert")
        if insert:
            chosen = self.v.inserts or []
            made = [self.part(insert, x, whole_print) for x in chosen]
            for x, (part, _) in zip(chosen, made):
                part["afterPage"] = x.after_page
            self.inputs["inserts"] = [part for part, _ in made]
            self.prices["inserts"] = PriceGroups([price for _, price in made])
        elif self.p.template_key == "booklet":
            self.inputs["inserts"] = []
        binding = get_param(self.p, "binding")
        if binding:
            b = next((i for i in binding.items if i.enabled and i.item_id == self.v.binding_id), None)
            item = self.ix.item(b.item_id) if b else None
            self.inputs["binding"] = Obj(id=item.id, name=item.name, type=b.type) if item and b else None
            self.prices["binding"] = self.item_price(item)

    def goods(self) -> None:
        p, v, ix = self.p, self.v, self.ix
        shirt = get_param(p, "shirt")
        if shirt:
            offered = {i.id: i for i in variant_items(ix, shirt)}
            chosen = [(offered[id], q) for id, q in shirt_cells(v) if q > 0 and id in offered]
            self.inputs["shirts"] = [Obj(id=i.id, name=i.name, quantity=q) for i, q in chosen]
            # one size table is one tier
            self.prices["shirts"] = PriceList([self.item_price(i) for i, _ in chosen], shared_tier=True)
        places = get_param(p, "places")
        if places:
            on = {i.key for i in places.items if i.enabled}
            self.inputs["places"] = [Obj(key=x.key, width=x.width, height=x.height) for x in v.places or [] if x.key in on]
        cup = get_param(p, "cup")
        if cup:
            item = by_id(enabled_items(ix, cup.groups), v.cup.item_id if v.cup else None)
            self.inputs["cup"] = Obj(id=item.id, name=item.name) if item else None
            self.prices["cup"] = self.item_price(item)
        stretch = get_param(p, "stretch")
        stretched = bool(stretch and v.stretch)
        if stretch:
            self.inputs.update(stretch=stretched, wrap=stretch.wrap_mm)
            self.add_item("frame", self.toggled(stretch.frames, v.frame_id))
        fixing = get_param(p, "fixing")
        if fixing:
            self.add_item("fixing", None if stretch and not stretched else self.toggled(fixing.items, v.fixing_id))

    def toggled(self, items: list, id: Optional[int]) -> Optional[SourceItem]:
        return self.ix.item(id) if any(x.enabled and x.item_id == id for x in items) else None

    def build(self) -> Built:
        p, v, inputs = self.p, self.v, self.inputs
        fit = self.size()
        whole_print = self.paper(fit)
        self.works("post")
        self.works("custom")

        shirt = get_param(p, "shirt")
        quantity = get_param(p, "quantity")
        sets = get_param(p, "sets")
        if quantity:
            inputs["quantity"] = shirts_total(v) if shirt else v.quantity if v.quantity is not None else quantity.default
        if sets:
            inputs["sets"] = max(1, v.sets if v.sets is not None else sets.default)
        self.booklet(whole_print)
        self.goods()

        for e in p.calculation.extras:
            if e.name and e.name not in inputs:
                self.add_item(e.name, self.ix.item(e.item_id), *fit)

        # parameters the product does not have
        present = {x.type for x in p.params}
        for type, names in PARAM_VARS.items():
            if type not in present:
                for name in names:
                    if name not in inputs:
                        self.forbidden[name] = f"Параметр «{PARAM_LABEL[type]}» прибрано з виробу"

        if p.template_key == "booklet":
            divisor = inputs.get("sets", 1)
        elif shirt:
            divisor = shirts_total(v)
        else:
            divisor = inputs.get("quantity", 1) * inputs.get("sets", 1)
        return Built(inputs, self.prices, self.forbidden, divisor)


def _margin(o: ResolvedOption) -> float:
    """the largest of the four"""
    m = o.machine.margins
    return max(m.top, m.bottom, m.left, m.right)


def build_calc(p: Product, v: CalcValues, ix: SourceIndex) -> Built:
    """`v`: complete values, see CalcValues.over()"""
    return _Builder(p, v, ix).build()


def run_built(p: Product, b: Built, trace: bool = False) -> CalcOutput:
    options = RunOptions(inputs=b.inputs, methods=real_methods(p.tech.rotate), reserved=(*ALL_VARS, *METHOD_NAMES), forbidden=b.forbidden, trace=trace)
    out = calculate(p.calculation.code, options, b.prices, b.divisor)
    # kiss-cut is handed over on whole sheets: the price of 1 pc is by the pieces the customer really gets
    items = out.result.get("items") if out.result else None
    if isinstance(items, (int, float)) and items > max(b.divisor, 0):
        out.per_item = js_round(out.total / items * 100) / 100
    return out
