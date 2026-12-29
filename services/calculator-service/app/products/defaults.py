"""The values a calculator opens with. Port of defaultValues() of admin-v2 features/constructor/model/inputs.ts."""
from typing import Callable, Iterable, Optional, TypeVar

from app.products.models import CalcValues, CupValue, GroupOption, InsertValues, OptionParam, PartParam, Parts, PartValues, PlaceValue, Product, ShirtValue, SizeValue, VariantsParam, WorkGroup, WorkOption, WorkValue
from app.products.params import get_param
from app.products.sources import SourceIndex, available_coatings, by_id, default_option, enabled_items, variant_items

T = TypeVar("T")

#: the print of a new T-shirt while the parameter has no ready formats: A4
_DEFAULT_PRINT = (210, 297)


def _pick(items: Iterable[T], ok: Callable[[T], bool]) -> Optional[T]:
    items = list(items)
    return next((x for x in items if ok(x)), items[0] if items else None)


def _asked_options(ix: SourceIndex, g: WorkGroup) -> list[tuple[GroupOption, WorkOption, list[OptionParam]]]:
    """options of the group the product asks for, with the allowed parameters"""
    group = ix.groups.get(g.group_id)
    out = []
    for option in group.options if group else []:
        cfg = next((o for o in g.options if o.option_id == option.id and o.enabled), None)
        params = [p for p in option.params if p.id in cfg.param_ids] if cfg else []
        if cfg and params:
            out.append((option, cfg, params))
    return out


def _work(ix: SourceIndex, g: WorkGroup, item_id: int) -> WorkValue:
    return WorkValue(
        group_id=g.group_id,
        item_id=item_id,
        count=max(1, g.default_count) if g.ask_count else 1,
        options=[WorkValue.Choice(option_id=option.id, param_id=(next((p for p in params if p.id == cfg.default_param_id), params[0])).id) for option, cfg, params in _asked_options(ix, g)],
    )


def _works(ix: SourceIndex, groups: list[WorkGroup]) -> list[WorkValue]:
    return [_work(ix, g, g.default_item_id) for g in groups if g.default_item_id is not None and by_id(enabled_items(ix, [g]), g.default_item_id)]


def _part(ix: SourceIndex, pp: PartParam) -> dict:
    item = _pick(enabled_items(ix, pp.material.groups), lambda i: i.id == pp.material.default_item_id)
    coating = by_id(available_coatings(ix, item, pp.coating), pp.coating.default_item_id) if pp.coating else None
    option = default_option(ix, "print", item, pp.print)
    return {
        "enabled": not pp.optional,
        "pages": pp.pages.default,
        "material_id": item.id if item else None,
        "print_key": option.key if option else None,
        "coating_front_id": coating.id if coating else None,
        "coating_back_id": coating.id if coating else None,
    }


def _shirt(ix: SourceIndex, p: VariantsParam, quantity: float) -> ShirtValue:
    # values of a characteristic, in the order they first appear in the groups
    items = [i for g in p.groups for i in ix.by_group.get(g.group_id, [])]
    choice: dict[str, str] = {}
    for a in p.attributes:
        if a.placement != "choice":
            continue
        values = [v for v in dict.fromkeys(i.attributes.get(a.key) for i in items) if v and v not in a.disabled_values]
        if values:
            choice[a.key] = a.default if a.default and a.default in values else values[0]
    want = dict(choice)
    for placement in ("rows", "columns"):
        axis = next((a for a in p.attributes if a.placement == placement), None)
        if axis and axis.default is not None:
            want[axis.key] = axis.default
    cell = next((i for i in variant_items(ix, p) if all(i.attributes.get(k) == v for k, v in want.items())), None)
    return ShirtValue(choice=choice, cells={cell.id: quantity} if cell else {})


def default_values(p: Product, ix: SourceIndex) -> CalcValues:
    v = CalcValues()
    size = get_param(p, "size")
    if size:
        i = size.default_preset if size.default_preset is not None else 0
        if 0 <= i < len(size.presets):
            pr = size.presets[i]
            v.size = SizeValue(preset=i, width=pr.width, height=pr.height, diameter=pr.diameter, radius=pr.radius)
        else:
            low = {k: getattr(size.fields, k).min if getattr(size.fields, k).enabled else 0 for k in ("width", "height", "diameter", "radius")}
            v.size = SizeValue(preset=None, **low)

    material = get_param(p, "material")
    item = _pick(enabled_items(ix, material.groups), lambda i: i.id == material.default_item_id) if material else None
    v.material_id = item.id if item else None
    shirt = get_param(p, "shirt")
    print_ = get_param(p, "print")
    if print_:
        printed = item or (_pick(variant_items(ix, shirt), lambda _: True) if shirt else None)
        option = default_option(ix, "print", printed, print_)
        v.print_key = option.key if option else None
    cut = get_param(p, "cut")
    if cut:
        option = default_option(ix, "cut", item, cut)
        v.cut_key = option.key if option else None
    coating = get_param(p, "coating")
    if coating:
        front = by_id(available_coatings(ix, item, coating), coating.default_item_id)
        v.coating_front_id = v.coating_back_id = front.id if front else None

    for kind in ("post", "custom"):
        works = get_param(p, kind)
        if works:
            setattr(v, kind, _works(ix, works.groups))
    quantity = get_param(p, "quantity")
    if quantity:
        v.quantity = quantity.default
    sets = get_param(p, "sets")
    if sets:
        v.sets = sets.default

    parts = {k: PartValues(**_part(ix, pp)) for k in ("cover", "block") if (pp := get_param(p, k))}
    if parts:
        v.parts = Parts(**parts)
    insert = get_param(p, "insert")
    if insert:
        v.inserts = [] if insert.optional else [InsertValues(**_part(ix, insert), after_page=2)]
    binding = get_param(p, "binding")
    if binding:
        chosen = _pick((i for i in binding.items if i.enabled), lambda i: i.item_id == binding.default_item_id)
        v.binding_id = chosen.item_id if chosen else None

    if shirt:
        v.shirt = _shirt(ix, shirt, quantity.default if quantity else 1)
    cup = get_param(p, "cup")
    if cup:
        one = _pick(enabled_items(ix, cup.groups), lambda i: i.id == cup.default_item_id)
        v.cup = CupValue(group_id=one.group_id if one else cup.groups[0].group_id if cup.groups else None, item_id=one.id if one else None)
    places = get_param(p, "places")
    if places:
        i = places.default_preset or 0
        w, h = (places.presets[i].width, places.presets[i].height) if i < len(places.presets) else _DEFAULT_PRINT
        v.places = [PlaceValue(key=x.key, width=w, height=h) for x in places.items if x.enabled and x.key in places.default_keys]
    stretch = get_param(p, "stretch")
    if stretch:
        v.stretch = stretch.default
        frame = _pick((f for f in stretch.frames if f.enabled), lambda f: f.item_id == stretch.default_frame_id)
        v.frame_id = frame.item_id if frame else None
    fixing = get_param(p, "fixing")
    if fixing and any(i.enabled and i.item_id == fixing.default_item_id for i in fixing.items):
        v.fixing_id = fixing.default_item_id
    return v
