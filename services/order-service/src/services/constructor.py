"""Rules of «Конструктор виробів»: the products, their history, the link with the options of machines."""
import copy
import json
import uuid
from pathlib import Path
from typing import Any, Iterable, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.constructor import ConstructorEvents, ConstructorProducts
from src.models.nomenclature import NomGroups
from src.models.user import Users
from src.services import nomenclature as nom
from src.services.access import full_name
from src.services.equipment import all_machines
from src.services.product_history import STATUS

Json = dict[str, Any]

# what a new product starts from; written by the code of admin-v2 (features/constructor/serverTemplates.test.ts), without
# the groups and positions: every installation has its own
_FILE = json.loads((Path(__file__).parent.parent / "product_templates.json").read_text(encoding="utf-8"))
TEMPLATES: list[Json] = _FILE["templates"]
CATEGORIES: list[Json] = _FILE["categories"]
_TEMPLATE_NAME = {t["key"]: t["name"] for t in TEMPLATES}
_CATEGORY_NAME = {c["id"]: c["name"] for c in CATEGORIES}

#: the parts a price depends on
_CALCULABLE = ("params", "calculation", "tech")
_PARTS = ("cover", "block", "insert")


def category_name(id: Optional[str]) -> str:
    return _CATEGORY_NAME.get(id or "", "")


def short_author(user: Users) -> str:
    """В. Власов"""
    return f"{user.name[:1]}. {user.lastname}" if user.lastname else user.name


async def load_products(db: AsyncSession) -> list[ConstructorProducts]:
    return list((await db.execute(select(ConstructorProducts))).scalars())


def as_json(p: ConstructorProducts) -> Json:
    """`Product` of admin-v2, the part that is compared and calculated"""
    return {
        "id": str(p.id), "name": p.name, "categoryId": p.category_id, "templateKey": p.template_key,
        "description": p.description, "status": p.status, "imageId": str(p.image_id) if p.image_id else None, "icon": p.icon,
        "params": p.params, "calculation": p.calculation, "tech": p.tech, "view": p.view,
    }


def calculable(p: ConstructorProducts) -> Json:
    return {"templateKey": p.template_key, **{k: getattr(p, k) for k in _CALCULABLE}}


# ---------------------------------------------------------------- history

def log(db: AsyncSession, p: ConstructorProducts, author: str, text: str, changes: Optional[list[Json]] = None) -> None:
    db.add(ConstructorEvents(product_id=p.id, author=author, text=text, changes=changes or []))


def log_created(db: AsyncSession, p: ConstructorProducts, user: Users, copy_of: Optional[str] = None) -> None:
    text = f"Створено копією виробу «{copy_of}»" if copy_of else f"Створено за шаблоном «{_TEMPLATE_NAME[p.template_key]}»"
    log(db, p, full_name(user), text)


def log_status(db: AsyncSession, p: ConstructorProducts, user: Users, was: str) -> None:
    log(db, p, full_name(user), "Змінено виріб", [{"label": "Стан", "from": STATUS[was], "to": STATUS[p.status]}])


# ---------------------------------------------------------------- where the products use the nomenclature and machines

def _by_type(p: ConstructorProducts) -> dict[str, Json]:
    return {x["type"]: x for x in p.params}


def _option_configs(p: ConstructorProducts) -> Iterable[tuple[str, Json, Json]]:
    """print and cut settings of a product with the parameter its materials come from"""
    params = _by_type(p)
    source = params.get("material") or params.get("shirt")
    for kind in ("print", "cut"):
        if kind in params and source:
            yield kind, params[kind], source
    for key in _PARTS:
        if key in params and params[key].get("print"):
            yield "print", params[key]["print"], params[key].get("material") or {}


async def option_usage(db: AsyncSession) -> dict[tuple[str, str], list[str]]:
    """(machine, option) → products that offer it for one of their materials"""
    groups = {str(k): g for k, g in (await nom.load_groups(db)).items()}
    items: dict[str, list] = {}
    for i in await nom.load_items(db):
        items.setdefault(str(i.group_id), []).append(i)
    options = {(str(m.id), o["id"]): o for m in await all_machines(db) for o in m.options}
    out: dict[tuple[str, str], list[str]] = {}
    for p in await load_products(db):
        for kind, cfg, source in _option_configs(p):
            off = [(a["key"], a.get("disabledValues") or []) for a in source.get("attributes") or []]
            for ref in source.get("groups") or []:
                for i in items.get(ref["groupId"], []):
                    if i.id in ref["excludedItemIds"] or any(i.attributes.get(key) in values for key, values in off):
                        continue
                    for b in nom.finishing_of(i, groups[ref["groupId"]])[kind]:
                        for mode in b["modes"]:
                            o = options.get((b["equipmentId"], mode))
                            if not o or (o["toggleable"] and not o["required"] and o["name"] in cfg["disabledOptionKeys"]):
                                continue
                            names = out.setdefault((b["equipmentId"], mode), [])
                            if p.name not in names:
                                names.append(p.name)
    return out


async def group_option_usage(db: AsyncSession, g: NomGroups) -> dict[str, list[str]]:
    """option of a group («Місце») → products that ask for it"""
    out: dict[str, list[str]] = {o["id"]: [] for o in g.options}
    for p in await load_products(db):
        params = _by_type(p)
        works = [w for kind in ("post", "custom") for w in params.get(kind, {}).get("groups") or [] if w["groupId"] == str(g.id)]
        for id in {o["optionId"] for w in works for o in w.get("options") or [] if o.get("enabled")} & set(out):
            out[id].append(p.name)
    return out


async def follow_options(db: AsyncSession, was: dict[str, str], now: dict[str, str]) -> None:
    """Products know the options of machines by their names. After a machine is saved (id → name before and after) a new
    name replaces the old one, and a name no machine offers any more leaves the products."""
    await db.flush()
    offered = {o["name"] for m in await all_machines(db) for o in m.options}
    renamed = {name: now.get(id) for id, name in was.items() if now.get(id) != name and name not in offered}
    if not renamed:
        return

    def keys(names: list[str]) -> list[str]:
        return [k for k in dict.fromkeys(renamed.get(n, n) for n in names) if k]

    for p in await load_products(db):
        params, tech = copy.deepcopy(p.params), copy.deepcopy(p.tech)
        by_type = {x["type"]: x for x in params}
        for cfg in [by_type.get("print"), by_type.get("cut"), *(by_type.get(k, {}).get("print") for k in _PARTS)]:
            if cfg:
                cfg["disabledOptionKeys"] = keys(cfg.get("disabledOptionKeys") or [])
                cfg["order"] = keys(cfg.get("order") or [])
                cfg["defaultOptionKey"] = renamed.get(cfg.get("defaultOptionKey"), cfg.get("defaultOptionKey"))
        rules = []
        for r in tech.get("rules") or []:
            kind, _, key = r["optionKey"].partition(":")
            if kind in ("print", "cut") and key in renamed:
                if not renamed[key]:
                    continue
                r["optionKey"] = f"{kind}:{renamed[key]}"
            rules.append(r)
        if "rules" in tech:
            tech["rules"] = rules
        if params != p.params or tech != p.tech:
            p.params, p.tech = params, tech
            log(db, p, "Система", "Оновлено назви опцій, змінені або видалені в обладнанні")


async def product_of(db: AsyncSession, id_: uuid.UUID, lock: bool = False) -> Optional[ConstructorProducts]:
    q = select(ConstructorProducts).where(ConstructorProducts.id == id_)
    return (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
