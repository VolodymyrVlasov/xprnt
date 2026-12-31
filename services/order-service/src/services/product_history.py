"""«Хронологія змін» of a product: what a save has changed, in the words of the editor.
Port of admin-v2 features/constructor/model/history.ts; tests/data/product_changes.json is written by its code
(calculator-service/tools/golden.test.ts).
"""
import json
from typing import Any, Callable, Iterable, Optional

Json = dict[str, Any]

STATUS = {"draft": "Чернетка", "enabled": "Увімкнено", "disabled": "Вимкнено"}
PARAM = {
    "size": "Розмір", "material": "Матеріал", "print": "Друк", "cut": "Порізка", "coating": "Покриття", "post": "Постобробка",
    "custom": "Кастомізація", "quantity": "Кількість", "sets": "Комплекти", "cover": "Обкладинка", "block": "Блок",
    "insert": "Вставка", "binding": "Скріплення", "shirt": "Футболка", "places": "Положення друку", "stretch": "Натяжка",
    "fixing": "Кріплення", "cup": "Чашка",
}
PLACE = {"front": "Перед", "back": "Спина", "sleeveLeft": "Рукав лівий", "sleeveRight": "Рукав правий", "wrap": "Чашка", "face": "Полотно", "sheetFront": "Лице", "sheetBack": "Зворот"}
FONTS = {"outlinedOrEmbedded": "Криві або вбудовані", "outlined": "Криві", "embedded": "Вбудовані"}
ORIENTATION = {"any": "Будь-яка", "portrait": "Книжкова", "landscape": "Альбомна"}
COLOR = {"cmyk": "CMYK", "rgbToCmyk": "RGB → CMYK", "spot": "Spot"}
FORMAT = {"pdf": "PDF", "tiff": "TIFF", "jpg": "JPG", "png": "PNG"}
REQUIREMENT = {
    "itemGap": "Відстань між стікерами", "safe": "Безпечна зона", "tolerance": "Допуск розміру", "dpi": "Мін. роздільність",
    "tac": "Сумарне покриття (TAC)", "fonts": "Шрифти", "orientation": "Орієнтація", "colorModel": "Колірна модель",
    "formats": "Формати", "cutLayer": "Шар контуру порізки", "whiteLayer": "Шар білил",
}
REQUIREMENT_UNIT = {"itemGap": "мм", "safe": "мм", "tolerance": "мм", "dpi": "dpi", "tac": "%"}
REQUIREMENT_VALUES = {"fonts": FONTS, "orientation": ORIENTATION, "colorModel": COLOR, "formats": FORMAT}

#: fields of the parameters and of «Тех. вимоги»
FIELD = {
    "width": "Ширина", "height": "Висота", "diameter": "Діаметр", "radius": "Радіус кутів",
    "min": "від", "max": "до", "step": "крок",
    "default": "за замовчуванням", "defaultPreset": "за замовчуванням", "defaultItemId": "за замовчуванням",
    "defaultOptionKey": "за замовчуванням", "defaultFrameId": "підрамник за замовчуванням",
    "defaultParamId": "за замовчуванням", "defaultKeys": "за замовчуванням", "defaultCount": "кількість за замовчуванням",
    "maxCount": "найбільша кількість", "allowCustom": "довільний розмір", "onlyInStock": "лише в наявності",
    "showStock": "показувати залишок", "required": "обовʼязково", "optional": "необовʼязкова",
    "allowDifferentSides": "різні плівки на сторонах", "per": "рахувати", "askCount": "вказувати кількість",
    "dataFile": "файл даних", "repeatable": "можна додати кілька разів", "edgeMm": "від краю, мм",
    "multiRun": "кілька тиражів", "pages": "сторінки", "material": "матеріал", "print": "друк", "coating": "покриття",
    "type": "вид", "minPages": "сторінок від", "maxPages": "сторінок до", "multiple": "кратність",
    "placement": "розташування", "groupFieldName": "назва поля групи", "seamGapMm": "відступ від шва, мм",
    "pressId": "термопрес", "wrapMm": "підворот, мм", "bleedMm": "Виліт, мм", "gapMm": "Відступ між виробами, мм",
    "makeready": "Приладка, арк", "rotate": "Поворот на аркуші", "safeMm": "Безпечна зона, мм",
    "springZoneMm": "Зона пружини, мм", "sizeToleranceMm": "Допуск розміру, мм", "minDpi": "Мін. роздільність, dpi",
    "tacMax": "Сумарне покриття (TAC), %", "fonts": "Шрифти", "orientation": "Орієнтація", "colorModels": "Колірна модель",
    "formats": "Формати",
}
#: wrappers whose own name says nothing
SILENT = {"fields", "groups", "items", "frames", "attributes", "options", "enabled", "presets"}
VALUE = {
    "per": {"item": "на виріб", "sheet": "на аркуш", "order": "на замовлення"},
    "placement": {"choice": "вибір", "rows": "рядки", "columns": "стовпці"},
    "type": {"staple": "скоба", "glue": "клей", "spring": "пружина"},
    "fonts": FONTS, "orientation": ORIENTATION, "colorModels": COLOR, "formats": FORMAT, "defaultKeys": PLACE,
}
#: lists of what is switched off: a new entry there is taken away from the product
OFF = {"excludedItemIds", "disabledItemIds", "disabledOptionKeys", "disabledValues"}
ITEM_LISTS = {"excludedItemIds", "disabledItemIds"}
DEFAULT_ITEM = {"defaultItemId", "defaultFrameId"}
_IDS = ("groupId", "itemId", "optionId", "key")


def param_label(type: str, template: Optional[str]) -> str:
    return "Тираж" if type == "sets" and template == "booklet" else PARAM.get(type, type)


def _num(x: float) -> str:
    """1 840,5: as the panel writes numbers"""
    s = f"{x:,.3f}".rstrip("0").rstrip(".")
    return s.replace(",", "\u00a0").replace(".", ",")


def _is_num(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def _text(x: Any) -> str:
    """a value nobody has a word for"""
    return x if isinstance(x, str) else _num(x) if _is_num(x) else json.dumps(x, ensure_ascii=False)


def _preset(p: Json) -> str:
    diameter = p.get("diameter") or 0
    dims = f"Ø {_num(diameter)}" if diameter > 0 else f"{_num(p.get('width') or 0)} × {_num(p.get('height') or 0)}"
    name = p.get("name")
    return f"{name} · {dims}" if name and name != dims else dims


def line_diff(a: str, b: str) -> tuple[list[str], list[str]]:
    """lines that are only in one of the texts, in their order: added, removed"""
    x, y = a.split("\n"), b.split("\n")
    # the same beginning and end need no table
    start = 0
    while start < min(len(x), len(y)) and x[start] == y[start]:
        start += 1
    end = 0
    while end < min(len(x), len(y)) - start and x[-1 - end] == y[-1 - end]:
        end += 1
    x, y = x[start:len(x) - end], y[start:len(y) - end]
    added: list[str] = []
    removed: list[str] = []
    if len(x) * len(y) > 4_000_000:
        added, removed = y, x
    else:
        same = [[0] * (len(y) + 1) for _ in range(len(x) + 1)]
        for i in range(len(x) - 1, -1, -1):
            for j in range(len(y) - 1, -1, -1):
                same[i][j] = same[i + 1][j + 1] + 1 if x[i] == y[j] else max(same[i + 1][j], same[i][j + 1])
        i = j = 0
        while i < len(x) or j < len(y):
            if i < len(x) and j < len(y) and x[i] == y[j]:
                i, j = i + 1, j + 1
            elif j >= len(y) or (i < len(x) and same[i + 1][j] >= same[i][j + 1]):
                removed.append(x[i])
                i += 1
            else:
                added.append(y[j])
                j += 1
    return [s.strip() for s in added if s.strip()], [s.strip() for s in removed if s.strip()]


class _Differ:
    def __init__(self, sources: Json):
        self.out: list[Json] = []
        self.items = {i["id"]: i["name"] for i in sources["items"]}
        self.groups = {g["id"]: g["name"] for g in sources["groups"]}
        self.machines = {m["id"]: m["name"] for m in sources["machines"]}
        self.options = {o["id"]: o for g in sources["groups"] for o in g["options"]}

    def item(self, id: Any) -> str:
        return self.items.get(id) or f"№ {id}"

    def option_param(self, option_id: Any, id: Any) -> str:
        params = self.options.get(option_id, {}).get("params", [])
        return next((p["name"] for p in params if p["id"] == id), _text(id))

    def name_of(self, x: Json) -> Optional[str]:
        """what an entry of a list is called and recognized by"""
        if "groupId" in x:
            return self.groups.get(x["groupId"], "Група видалена")
        if "itemId" in x:
            return self.item(x["itemId"])
        if "optionId" in x:
            return self.options.get(x["optionId"], {}).get("name", "Опція")
        if "key" in x:
            return PLACE.get(x["key"], _text(x["key"]))
        return None

    def show(self, key: str, v: Any, owner: Json) -> str:
        if v is None or v == "":
            return "немає"
        if isinstance(v, bool):
            return ("дозволено" if v else "заборонено") if key == "rotate" else "так" if v else "ні"
        if key == "defaultPreset":
            presets = owner.get("presets") or []
            return _preset(presets[v] if _is_num(v) and 0 <= v < len(presets) else {})
        if key in DEFAULT_ITEM:
            return self.item(v)
        if key == "pressId":
            return self.machines.get(v, _text(v))
        if key == "defaultParamId":
            return self.option_param(owner.get("optionId"), v)
        words = VALUE.get(key, {})
        return words[v] if isinstance(v, str) and v in words else _text(v)

    def push(self, path: list[str], **change: Any) -> None:
        self.out.append({"label": " · ".join(path), **change})

    def lists(self, path: list[str], added: list[str], removed: list[str]) -> None:
        if added or removed:
            self.push(path, **({"added": added} if added else {}), **({"removed": removed} if removed else {}))

    def values(self, path: list[str], key: str, a: list, b: list, owner: Json) -> None:
        if (a or b) and all(isinstance(x, dict) for x in [*a, *b]):
            if key == "presets" or self.name_of((a or b)[0]) is None:
                return self.lists(path, [_preset(x) for x in b if x not in a], [_preset(x) for x in a if x not in b])
            return self.entries(path, a, b)
        if key == "order":
            if sorted(map(str, a)) == sorted(map(str, b)):
                self.push([*path, "порядок"])
            return None

        def label(x: Any) -> str:
            if key in ITEM_LISTS:
                return self.item(x)
            return self.option_param(owner.get("optionId"), x) if key == "paramIds" else self.show(key, x, owner)

        plus, minus = [label(x) for x in b if x not in a], [label(x) for x in a if x not in b]
        if key in OFF:
            plus, minus = minus, plus
        return self.lists(path, plus, minus)

    def entries(self, path: list[str], a: list[Json], b: list[Json]) -> None:
        """groups, positions, options, places: with their own settings"""

        def id_of(x: Json) -> str:
            return str(next((x[k] for k in _IDS if x.get(k) is not None), None))

        was, now = {id_of(x): x for x in reversed(a)}, {id_of(x): x for x in reversed(b)}

        def on(x: Optional[Json]) -> bool:
            return x is not None and x.get("enabled") is not False

        def name(x: Json) -> str:
            return self.name_of(x) or ""

        self.lists(path, [name(x) for x in b if on(x) and not on(was.get(id_of(x)))], [name(x) for x in a if on(x) and not on(now.get(id_of(x)))])
        for x in b:
            old = was.get(id_of(x))
            if old:
                self.walk([*path, name(x)], {**old, "enabled": True}, {**x, "enabled": True})
        if [k for k in map(id_of, a) if k in now] != [k for k in map(id_of, b) if k in was]:
            self.push([*path, "порядок"])

    def walk(self, path: list[str], a: Json, b: Json) -> None:
        for key in dict.fromkeys([*a, *b]):
            x, y = a.get(key), b.get(key)
            # the default size is an index: the same number may mean another size
            if key == "groupId" or (self.show(key, x, a) == self.show(key, y, b) if key == "defaultPreset" else x == y):
                continue
            quiet = key in SILENT or key in OFF or key in ("order", "paramIds")
            next_ = path if quiet else [*path, FIELD.get(key, key)]
            if isinstance(x, list) and isinstance(y, list):
                self.values(next_, key, x, y, b)
            elif isinstance(x, dict) and isinstance(y, dict):
                self.walk(next_, x, y)
            elif isinstance(x, dict) or isinstance(y, dict):
                # a whole block of settings is switched on or off
                self.push(next_, **_switched(isinstance(x, dict), isinstance(y, dict)))
            elif key == "enabled":
                self.push(next_, **_switched(bool(x), bool(y)))
            else:
                self.push(next_, **{"from": self.show(key, x, a), "to": self.show(key, y, b)})


def _switched(was: bool, now: bool) -> Json:
    return {"from": "увімкнено" if was else "вимкнено", "to": "увімкнено" if now else "вимкнено"}


def product_changes(was: Json, now: Json, sources: Json, category_name: Callable[[Optional[str]], str]) -> list[Json]:
    d = _Differ(sources)

    def field(label: str, a: str, b: str) -> None:
        if a != b:
            d.push([label], **{"from": a or "немає", "to": b or "немає"})

    field("Назва", was["name"], now["name"])
    field("Категорія", category_name(was["categoryId"]), category_name(now["categoryId"]))
    field("Стан", STATUS[was["status"]], STATUS[now["status"]])
    field("Опис", was["description"], now["description"])
    if was["imageId"] != now["imageId"]:
        there = ("інше" if was["imageId"] else "є") if now["imageId"] else "немає"
        d.push(["Фото"], **{"from": "є" if was["imageId"] else "немає", "to": there})
    if was["icon"] != now["icon"]:
        d.push(["Іконка"])

    template = now["templateKey"]
    old, new = ({p["type"]: p for p in x["params"]} for x in (was, now))
    d.lists(["Параметри"], [param_label(t, template) for t in new if t not in old], [param_label(t, template) for t in old if t not in new])
    for type, p in new.items():
        if type in old:
            d.walk([param_label(type, template)], {**old[type], "type": ""}, {**p, "type": ""})
    if [t for t in old if t in new] != [t for t in new if t in old]:
        d.push(["Порядок параметрів"])

    c, k = was["calculation"], now["calculation"]
    if c["code"] != k["code"]:
        added, removed = line_diff(c["code"], k["code"])
        d.push(["Код розрахунку"], code=True, **({"added": added} if added else {}), **({"removed": removed} if removed else {}))

    def only(xs: Iterable[Any], other: list, text: Callable[[Any], str]) -> list[str]:
        return [text(x) for x in xs if x not in other]

    def extra(x: Json) -> str:
        return x["name"] if x["itemId"] is None else f"{x['name']} = {d.item(x['itemId'])}"

    d.lists(["Додаткові змінні"], only(k["extras"], c["extras"], extra), only(c["extras"], k["extras"], extra))

    # prices of the day are stored with an example: only the values and the expected price are its change
    e1, e2 = ([{f: x[f] for f in ("label", "values", "expected")} for x in y["examples"]] for y in (c, k))

    def example(x: Json) -> str:
        return x["label"] if x["expected"] is None else f"{x['label']} → {_num(x['expected'])} ₴"

    d.lists(["Контрольні приклади"], only(e2, e1, example), only(e1, e2, example))

    t1, t2 = ({f: v for f, v in x["tech"].items() if f != "rules"} for x in (was, now))
    d.walk(["Тех. вимоги"], t1, t2)
    r1, r2 = (x["tech"].get("rules") or [] for x in (was, now))

    def rule(r: Json) -> str:
        kind, _, key = r["optionKey"].partition(":")
        name = key if kind in ("print", "cut") or not key.isdecimal() else d.items.get(int(key), key)
        words, unit = REQUIREMENT_VALUES.get(r["requirement"]), REQUIREMENT_UNIT.get(r["requirement"])
        value = ", ".join(words.get(v, v) for v in r["value"].split(",") if v) if words else f"{r['value']} {unit}" if unit else r["value"]
        level = "обовʼязково" if r["level"] == "error" else "попередження"
        return f"{name}: {REQUIREMENT.get(r['requirement'], r['requirement'])}: {value} ({level})"

    d.lists(["Вимоги за опцією"], only(r2, r1, rule), only(r1, r2, rule))
    if was["view"] != now["view"]:
        d.push(["Вигляд калькулятора"])
    return d.out
