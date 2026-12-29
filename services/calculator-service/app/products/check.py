"""The check of a product before it is switched on, its control examples and the preview of its code.
Port of admin-v2 features/constructor/model/validate.ts and of the preview of its mock backend.
"""
import math
import re
from typing import Any, Iterable, Optional

from app.calculation.interpreter import plain
from app.calculation.methods import METHOD_NAMES
from app.calculation.pricing import Priceable, PriceGroup, PriceGroups, PriceList, PriceMap
from app.calculation.run import CalcOutput
from app.calculation.values import js_round, json_number, number_text
from app.products.defaults import default_values
from app.products.inputs import build_calc, run_built
from app.products.models import CalcValues, CheckedProduct, Example, OptionsConfig, Product, QuantityParam, Range, SourceItem, Sources, WorkGroup
from app.products.params import ALL_VARS, PARAM_LABEL, get_param
from app.products.plan import respond_indexed
from app.products.sources import Kind, SourceIndex, available_coatings, enabled_items, options_of, variant_items

Json = dict[str, Any]

_TOLERANCE = 0.01 + 1e-9
_EXTRA_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_RESERVED = {*ALL_VARS, *METHOD_NAMES, "Math", "result"}
_POSITIONS = ("позиція", "позиції", "позицій")

_text = number_text


def _lower_first(s: str) -> str:
    return s[:1].lower() + s[1:]


def _money(x: float) -> str:
    """1 840,50"""
    return f"{js_round(x * 100) / 100:,.2f}".replace(",", "\u00a0").replace(".", ",")


def param_label(type: str, template: Optional[str]) -> str:
    return "Тираж" if type == "sets" and template == "booklet" else PARAM_LABEL[type]


# ---------------------------------------------------------------- control examples


def _run(p: Product, v: CalcValues, ix: SourceIndex, trace: bool = False) -> tuple[CalcOutput, PriceMap]:
    built = build_calc(p, v.over(default_values(p, ix)), ix)
    return run_built(p, built, trace), built.prices


def check_example(p: Product, ex: Example, ix: SourceIndex) -> Json:
    """ok; prices: only the prices of the nomenclature have changed since; mismatch; error of the code"""
    out, _ = _run(p, ex.values, ix)
    if out.error:
        return {"id": ex.id, "total": None, "status": "error", "prices": {}}
    priced = [r for r in out.rows if r["priced"]]
    status = "ok"
    if ex.expected is not None and abs(out.total - ex.expected) > _TOLERANCE:
        stored = js_round(sum(js_round(r["qty"] * ex.prices.get(r["field"], r["price"]) * 100) / 100 for r in priced) * 100) / 100
        status = "prices" if ex.prices and abs(stored - ex.expected) <= _TOLERANCE else "mismatch"
    return {"id": ex.id, "total": json_number(out.total), "status": status, "prices": {r["field"]: r["price"] for r in priced}}


# ---------------------------------------------------------------- preview


def _units(prices: PriceMap, prefix: str = "") -> dict[str, str]:
    """units of the priced fields: the editor shows them beside the lines"""
    out: dict[str, str] = {}
    for key, p in prices.items():
        name = prefix + key
        if isinstance(p, Priceable):
            out[name] = p.unit
        elif isinstance(p, PriceList):
            first = next((x for x in p.items if x), None)
            if first:
                out[name] = first.unit
        elif isinstance(p, PriceGroup):
            out.update(_units(p.fields, f"{name}."))
        elif isinstance(p, PriceGroups):
            for i, x in enumerate(p.items):
                out.update(_units(x.fields, f"{name}[{i}]."))
    return out


def _shown(v: Any) -> Any:
    """a value of a line: Infinity and NaN are not JSON"""
    if isinstance(v, float) and not math.isfinite(v):
        return _text(v)
    if isinstance(v, dict):
        return {str(k): _shown(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_shown(x) for x in v]
    return v


def preview(p: CheckedProduct, values: CalcValues, sources: Sources) -> Json:
    """the code on the test values: what every line has given, the price and the control examples"""
    ix = SourceIndex(sources)
    out, prices = _run(p, values, ix, trace=True)
    e = out.error
    return {
        "result": None if e else out.result,
        "lines": {str(k): _shown(plain(v)) for k, v in out.lines.items()},
        "rows": out.rows,
        "total": json_number(out.total),
        "perItem": json_number(out.per_item),
        "errors": [{"message": e.message, "line": e.line or 1, "column": e.column or 0}] if e else [],
        "examples": [] if e else [check_example(p, x, ix) for x in p.calculation.examples],
        "units": _units(prices),
    }


def from_price(p: Product, ix: SourceIndex) -> Optional[float]:
    """«від … ₴/шт»: the default values at the largest usual quantity"""
    def top(q: Optional[QuantityParam]) -> Optional[float]:
        return max([q.default, *q.multi_run.presets]) if q else None

    v = CalcValues()
    if get_param(p, "quantity"):
        v.quantity = top(get_param(p, "quantity"))
    if p.template_key == "booklet":
        v.sets = top(get_param(p, "sets"))
    return respond_indexed(p, v, ix, "site")["perItem"]


# ---------------------------------------------------------------- the check


class _Check:
    def __init__(self, p: CheckedProduct, ix: SourceIndex):
        self.p = p
        self.ix = ix
        self.errors: list[Json] = []
        self.warnings: list[Json] = []
        self.type: Optional[str] = None

    def err(self, text: str) -> None:
        """an error of the parameter being checked"""
        self.errors.append({"text": text, "tab": "params", "paramType": self.type})

    def warn(self, text: str) -> None:
        self.warnings.append({"text": text, "tab": "params", "paramType": self.type})

    def range(self, label: str, r: Range, unit: str) -> None:
        default = getattr(r, "default", None)
        if not r.step > 0:
            self.err(f"{label}: крок має бути більшим за 0")
        if r.min > r.max:
            self.err(f"{label}: мінімум більший за максимум")
        if default is not None and not r.min <= default <= r.max:
            self.err(f"{label}: значення за замовчуванням {_text(default)} {unit} поза межами {_text(r.min)}–{_text(r.max)}")

    @staticmethod
    def no_price(item: SourceItem) -> bool:
        # the client's own paper costs nothing on purpose
        return not item.customer_owned and not any(x > 0 for x in item.prices)

    def materials(self, label: str, items: list[SourceItem], default_id: Optional[int]) -> None:
        if not items:
            self.err(f"{label}: немає жодної увімкненої позиції")
        if default_id is not None and all(i.id != default_id for i in items):
            self.err(f"{label}: позиція за замовчуванням вимкнена")
        for i in filter(self.no_price, items):
            self.err(f"{label}: немає ціни для «{i.name}»")
        for i in items:
            if max(0, i.stock - i.reserve) == 0 and not i.customer_owned:
                self.warn(f"«{i.name}»: залишок 0")

    def printable(self, label: str, items: list[SourceItem], cfg: Optional[OptionsConfig]) -> None:
        """materials without a print option that is switched on, by group"""
        if not cfg:
            return
        bad: dict[str, int] = {}
        for m in items:
            if not any(o.locked or o.key not in cfg.disabled_option_keys for o in options_of(self.ix, "print", m)):
                bad[m.group_id] = bad.get(m.group_id, 0) + 1
        for id, n in bad.items():
            group = self.ix.groups.get(id)
            word = _POSITIONS[0 if n == 1 else 1 if n < 5 else 2]
            self.err(f"{label} · {group.name if group else id}: {n} {word} без обладнання друку")

    def options(self, label: str, items: list[SourceItem], cfg: OptionsConfig, kind: Kind) -> None:
        found = [options_of(self.ix, kind, m) for m in items]
        locked = {o.key for options in found for o in options if o.locked}
        keys = dict.fromkeys(o.key for options in found for o in options)
        on = [k for k in [*(k for k in cfg.order if k in keys), *(k for k in keys if k not in cfg.order)] if k in locked or k not in cfg.disabled_option_keys]
        if cfg.required and not on:
            self.err(f"{label}: немає жодної увімкненої опції")
        if cfg.default_option_key and cfg.default_option_key not in on:
            self.err(f"{label}: опція за замовчуванням «{cfg.default_option_key}» вимкнена або недоступна")
        for k in on:
            free = next((o for options in found for o in options if o.key == k and not any(x > 0 for x in o.option.prices)), None)
            if free:
                self.err(f"{label}: немає ціни для «{k}» ({free.machine.short_name})")

    def works(self, label: str, groups: Iterable[WorkGroup]) -> None:
        for g in groups:
            group = self.ix.groups.get(g.group_id)
            name = f"{label} · {group.name if group else g.group_id}"
            items = enabled_items(self.ix, [g])
            if not items:
                self.err(f"{name}: немає жодної увімкненої позиції")
            if g.default_item_id is not None and all(i.id != g.default_item_id for i in items):
                self.err(f"{name}: позиція за замовчуванням вимкнена")
            if g.ask_count and g.default_count > g.max_count:
                self.err(f"{name}: типове значення більше за максимум")
            if g.ask_count and g.default_count < 1:
                self.err(f"{name}: типове значення менше за 1")
            for i in filter(self.no_price, items):
                self.err(f"{name}: немає ціни для «{i.name}»")

    # ---- the tabs of the editor

    def main(self) -> None:
        for ok, text in ((self.p.name.strip(), "вкажіть назву"), (self.p.category_id, "виберіть категорію"), (self.p.template_key, "виберіть шаблон")):
            if not ok:
                self.errors.append({"text": f"Основне · {text}", "tab": "main"})

    def params(self) -> None:
        p, ix = self.p, self.ix
        material, shirt = get_param(p, "material"), get_param(p, "shirt")
        papers = enabled_items(ix, material.groups) if material else []
        printed = papers if material else variant_items(ix, shirt) if shirt else []
        broken: dict[str, str] = {}
        for x in p.params:
            self.type = x.type
            label = param_label(x.type, p.template_key)
            match x.type:
                case "size":
                    self.size(label, x)
                case "material":
                    self.materials(label, papers, x.default_item_id)
                    self.printable(label, papers, get_param(p, "print"))
                case "print" | "cut":
                    self.options(label, printed, x, x.type)
                    if x.type == "print":
                        for m in printed:
                            for o in options_of(ix, "print", m):
                                if (o.locked or o.key not in x.disabled_option_keys) and o.machine.status == "repair":
                                    broken[o.machine.id] = o.machine.short_name
                case "coating":
                    if x.default_item_id is not None and not any(c.id == x.default_item_id for m in papers for c in available_coatings(ix, m, x)):
                        self.err(f"{label}: покриття за замовчуванням вимкнене")
                case "post" | "custom":
                    self.works(label, x.groups)
                case "quantity" | "sets":
                    self.quantity(label, x)
                case "cover" | "block" | "insert":
                    self.range(f"{label} · сторінки", x.pages, "стор")
                    items = enabled_items(ix, x.material.groups)
                    self.materials(f"{label} · матеріал", items, x.material.default_item_id)
                    self.printable(f"{label} · матеріал", items, x.print)
                    self.options(f"{label} · друк", items, x.print, "print")
                case "binding":
                    self.binding(label, x)
                case "shirt" | "cup":
                    items = variant_items(ix, x)
                    self.materials(label, items, x.default_item_id if x.type == "cup" else None)
                    if x.type == "shirt":
                        self.printable(label, items, get_param(p, "print"))
                case "places":
                    if not any(i.enabled for i in x.items):
                        self.err(f"{label}: увімкніть хоча б одне положення")
                    if x.seam_gap_mm < 0:
                        self.err(f"{label}: відступ від шва не може бути відʼємним")
                case "stretch":
                    if x.wrap_mm < 0:
                        self.err(f"{label}: підворот не може бути відʼємним")
                    if not any(f.enabled for f in x.frames):
                        self.err(f"{label}: увімкніть хоча б один підрамник")
                case "fixing":
                    if x.default_item_id is not None and not any(i.enabled and i.item_id == x.default_item_id for i in x.items):
                        self.err(f"{label}: варіант за замовчуванням вимкнений")
        self.type = "print"
        for name in broken.values():
            self.warn(f"{name} у ремонті")

    def size(self, label: str, x: Any) -> None:
        f = x.fields
        if not (f.width.enabled and f.height.enabled) and not f.diameter.enabled:
            self.err(f"{label}: увімкніть ширину й висоту або діаметр")
        for k in ("width", "height", "diameter", "radius"):
            if getattr(f, k).enabled:
                self.range(f"{label} · {k}", getattr(f, k), "мм")
        for pr in x.presets:
            for k in ("width", "height", "diameter"):
                field = getattr(f, k)
                if field.enabled and not field.min <= getattr(pr, k) <= field.max:
                    self.err(f"{label}: частий розмір «{pr.name or f'{_text(pr.width)} × {_text(pr.height)}'}» поза межами")
                    break
        if not x.allow_custom and not x.presets:
            self.err(f"{label}: додайте частий розмір або дозвольте довільний")

    def quantity(self, label: str, x: QuantityParam) -> None:
        self.range(label, x, "шт")
        if x.step > 0 and math.fmod(x.default - x.min, x.step) != 0:
            self.err(f"{label}: значення за замовчуванням не кратне кроку")
        for q in x.multi_run.presets if x.multi_run.enabled else []:
            if not x.min <= q <= x.max or (x.step > 0 and math.fmod(q - x.min, x.step) != 0):
                self.err(f"{label}: типова кількість {_text(q)} поза межами або не кратна кроку")

    def binding(self, label: str, x: Any) -> None:
        on = [i for i in x.items if i.enabled]
        if not on:
            self.err(f"{label}: немає жодного увімкненого варіанта")
        if x.default_item_id is not None and all(i.item_id != x.default_item_id for i in on):
            self.err(f"{label}: варіант за замовчуванням вимкнений")
        for i in on:
            item = self.ix.item(i.item_id)
            name = item.name if item else str(i.item_id)
            if i.min_pages > i.max_pages:
                self.err(f"{label} · {name}: мінімум сторінок більший за максимум")
            if not i.multiple > 0:
                self.err(f"{label} · {name}: кратність має бути більшою за 0")
            if item and self.no_price(item):
                self.err(f"{label}: немає ціни для «{name}»")

    def calculation(self) -> None:
        p = self.p

        def err(text: str, line: Optional[int] = None) -> None:
            self.errors.append({"text": f"Розрахунок · {text}", "tab": "calc", **({"line": line} if line else {})})

        def warn(text: str) -> None:
            self.warnings.append({"text": f"Розрахунок · {text}", "tab": "calc"})

        out, _ = _run(p, CalcValues(), self.ix)
        if out.error:
            err(f"рядок {out.error.line}: {_lower_first(out.error.message)}", out.error.line)
        names: list[str] = []
        for e in p.calculation.extras:
            title = f"додаткова номенклатура «{e.name}»"
            if not _EXTRA_NAME.fullmatch(e.name):
                err(f"{title}: лише латиниця, цифри й _")
            elif e.name in _RESERVED:
                err(f"{title}: імʼя зарезервоване")
            elif e.name in names:
                err(f"{title}: імʼя вже зайняте")
            names.append(e.name)
            item = self.ix.item(e.item_id)
            if e.item_id is None:
                err(f"{title}: виберіть позицію")
            elif not item:
                err(f"{title}: позицію видалено з номенклатури")
            elif self.no_price(item):
                err(f"немає ціни для «{item.name}»")
            if out.result and e.name not in out.result:
                warn(f"у result немає поля {e.name}")
        for ex in p.calculation.examples if not out.error else []:
            r = check_example(p, ex, self.ix)
            if r["status"] in ("mismatch", "error"):
                got = "—" if r["total"] is None else f"{_money(r['total'])} ₴"
                err(f"приклад «{ex.label}»: очікується {_money(ex.expected or 0)} ₴, розраховано {got}")
            elif r["status"] == "prices":
                warn(f"приклад «{ex.label}»: ціни змінились")

    def tech(self) -> None:
        t = self.p.tech
        wrong = (
            (t.bleed_mm < 0 or t.gap_mm < 0 or t.makeready < 0, "виліт, відступ і приладка не можуть бути відʼємними"),
            (t.safe_mm < 0 or t.spring_zone_mm < 0 or t.size_tolerance_mm < 0, "безпечна зона й допуск не можуть бути відʼємними"),
            (t.min_dpi <= 0, "вкажіть мінімальну роздільність"),
            (t.tac_max <= 0, "вкажіть сумарне покриття (TAC)"),
            (not t.color_models, "виберіть колірну модель"),
            (not t.formats, "виберіть формати файлів"),
            *((not r.value.strip(), f"вимога за опцією «{r.option_key.partition(':')[2]}»: вкажіть значення") for r in t.rules),
        )
        self.errors += [{"text": f"Тех. вимоги · {text}", "tab": "tech"} for bad, text in wrong if bad]


def validate(p: CheckedProduct, sources: Sources) -> Json:
    """errors keep the product switched off, warnings do not"""
    c = _Check(p, SourceIndex(sources))
    c.main()
    c.params()
    c.calculation()
    c.tech()
    return {"errors": c.errors, "warnings": c.warnings}
