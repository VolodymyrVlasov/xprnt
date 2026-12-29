"""Where the options of a product come from. Port of admin-v2 features/constructor/model/sources.ts.

Materials, works, binding, T-shirts and cups are nomenclature groups. Print, cut and coating are derived from
the finishing of the selected material: its own finishing overrides the finishing of its group, machines that
fail the carrier or the format are skipped. The same option name on several machines is one option; the order
of the nomenclature chooses the machine.
"""
from dataclasses import dataclass
from typing import Hashable, Iterable, Literal, Optional, TypeVar

from app.products.models import CoatingConfig, Finishing, GroupRef, OptionsConfig, SourceGroup, SourceItem, SourceMachine, SourceOption, Sources, VariantsParam

Kind = Literal["print", "cut"]
K = TypeVar("K", bound=Hashable)

_UNIT_LABEL = {"sheet": "арк", "m2": "м²", "mp": "м", "pcs": "шт", "op": "оп"}


class SourceIndex:
    def __init__(self, sources: Sources):
        self.groups: dict[str, SourceGroup] = {g.id: g for g in sources.groups}
        self.items: dict[int, SourceItem] = {i.id: i for i in sources.items}
        self.machines: dict[str, SourceMachine] = {m.id: m for m in sources.machines}
        self.by_group: dict[str, list[SourceItem]] = {}
        for i in sources.items:
            self.by_group.setdefault(i.group_id, []).append(i)

    def item(self, id: Optional[int]) -> Optional[SourceItem]:
        return None if id is None else self.items.get(id)

    def unit_of(self, item: SourceItem) -> str:
        group = self.groups.get(item.group_id)
        return _UNIT_LABEL[group.unit if group else "pcs"]


@dataclass(frozen=True)
class ResolvedOption:
    machine: SourceMachine
    option: SourceOption

    @property
    def key(self) -> str:
        return self.option.name

    @property
    def locked(self) -> bool:
        """cannot be switched off in the product"""
        return self.option.required or not self.option.toggleable


def by_id(items: Iterable[SourceItem], id: Optional[int]) -> Optional[SourceItem]:
    return next((i for i in items if i.id == id), None)


def enabled_items(ix: SourceIndex, groups: Iterable[GroupRef]) -> list[SourceItem]:
    """items of the groups that are not excluded, in the order of the groups"""
    return [i for g in groups for i in ix.by_group.get(g.group_id, []) if i.id not in g.excluded_item_ids]


def finishing_of(ix: SourceIndex, item: SourceItem) -> Finishing:
    group = ix.groups.get(item.group_id)
    return item.finishing or (group.finishing if group else Finishing())


def inside(x: float, low: Optional[float], high: Optional[float]) -> bool:
    return (low is None or x >= low) and (high is None or x <= high)


def sheet_fits(m: SourceMachine, w: float, h: float) -> bool:
    """either way round"""
    return any(inside(a, m.min_w, m.max_w) and inside(b, m.min_h, m.max_h) for a, b in ((w, h), (h, w)))


def machine_fits(m: SourceMachine, item: SourceItem) -> bool:
    # goods (T-shirts, cups) have no format, machines are not filtered by it
    if not item.roll_widths and not any(s.w > 0 and s.h > 0 for s in item.sizes):
        return True
    if m.carrier != item.carrier:
        return False
    if item.carrier == "roll":
        return any(inside(r.width, m.roll_min_w, m.roll_max_w) for r in item.roll_widths)
    return any(s.w > 0 and sheet_fits(m, s.w, s.h) for s in item.sizes)


def _options_of(ix: SourceIndex, kind: Kind, item: SourceItem) -> list[ResolvedOption]:
    """options of a material on every machine, by the priority of the nomenclature"""
    out: list[ResolvedOption] = []
    seen: set[tuple[str, str]] = set()
    long_side = max((max(s.w, s.h) for s in item.sizes), default=0)
    for b in getattr(finishing_of(ix, item), kind):
        m = ix.machines.get(b.equipment_id)
        if not m or not machine_fits(m, item):
            continue
        for mode in b.modes:
            o = next((x for x in m.options if x.id == mode), None)
            if not o or (m.id, o.name) in seen:
                continue
            if item.carrier == "sheet" and o.max_length_mm is not None and long_side > o.max_length_mm:
                continue
            seen.add((m.id, o.name))
            out.append(ResolvedOption(m, o))
    return out


def ordered(keys: Iterable[K], order: list[K]) -> list[K]:
    """the stored order first, then new keys in their natural order"""
    keys = list(keys)
    return [k for k in order if k in keys] + [k for k in keys if k not in order]


def options_of(ix: SourceIndex, kind: Kind, item: SourceItem) -> list[ResolvedOption]:
    """one option per name: of the first machine by priority"""
    return list({o.key: o for o in reversed(_options_of(ix, kind, item))}.values())[::-1]


def machine_options(ix: SourceIndex, kind: Kind, item: Optional[SourceItem], cfg: OptionsConfig) -> list[ResolvedOption]:
    """what a manager can pick for a material, in the order of the product; every machine is a separate row"""
    if not item:
        return []
    every = _options_of(ix, kind, item)
    # the first machine by priority says whether the option may be switched off
    first = {o.key: o for o in options_of(ix, kind, item)}
    keys = [k for k in dict.fromkeys(o.key for o in every) if first[k].locked or k not in cfg.disabled_option_keys]
    return [o for k in ordered(keys, cfg.order) for o in every if o.key == k]


def pick_option(ix: SourceIndex, kind: Kind, item: Optional[SourceItem], cfg: OptionsConfig, key: Optional[str], machine_id: Optional[str] = None) -> Optional[ResolvedOption]:
    """the machine is the one picked by hand, or the first by priority"""
    if not key:
        return None
    options = [o for o in machine_options(ix, kind, item, cfg) if o.key == key]
    return next((o for o in options if o.machine.id == machine_id), options[0] if options else None)


def default_option(ix: SourceIndex, kind: Kind, item: Optional[SourceItem], cfg: OptionsConfig) -> Optional[ResolvedOption]:
    """the default if the material has it, otherwise the first one"""
    options = machine_options(ix, kind, item, cfg)
    return next((o for o in options if o.key == cfg.default_option_key), options[0] if options and cfg.required else None)


def available_coatings(ix: SourceIndex, item: Optional[SourceItem], cfg: Optional[CoatingConfig]) -> list[SourceItem]:
    if not item or not cfg:
        return []
    ids = [id for c in finishing_of(ix, item).coatings for id in c.variants if id in ix.items and id not in cfg.disabled_item_ids]
    return [ix.items[id] for id in ordered(ids, cfg.order)]


def coating_sides(ix: SourceIndex, item: SourceItem) -> int:
    group = ix.groups.get(item.group_id)
    return 2 if group is None or group.sides is None else group.sides


def variant_items(ix: SourceIndex, p: VariantsParam) -> list[SourceItem]:
    """T-shirts or cups of the product: not excluded, no value switched off"""
    return [i for i in enabled_items(ix, p.groups) if all(i.attributes.get(a.key) not in a.disabled_values for a in p.attributes)]
