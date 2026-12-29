"""Names of the parameters and the variables they give the code. Port of admin-v2 features/constructor/model/params.ts."""
from typing import Any

from app.products.models import Product

PARAM_LABEL = {
    "size": "Розмір",
    "material": "Матеріал",
    "print": "Друк",
    "cut": "Порізка",
    "coating": "Покриття",
    "post": "Постобробка",
    "custom": "Кастомізація",
    "quantity": "Кількість",
    "sets": "Комплекти",
    "cover": "Обкладинка",
    "block": "Блок",
    "insert": "Вставка",
    "binding": "Скріплення",
    "shirt": "Футболка",
    "places": "Положення друку",
    "stretch": "Натяжка",
    "fixing": "Кріплення",
    "cup": "Чашка",
}

PARAM_VARS = {
    "size": ("width", "height", "diameter", "radius"),
    "material": ("material",),
    "print": ("print",),
    "cut": ("cut",),
    "coating": ("coatingFront", "coatingBack"),
    "post": ("post",),
    "custom": ("custom",),
    "quantity": ("quantity",),
    "sets": ("sets",),
    "cover": ("cover",),
    "block": ("block",),
    "insert": ("inserts",),
    "binding": ("binding",),
    "shirt": ("shirts",),
    "places": ("places",),
    "stretch": ("stretch", "wrap", "frame"),
    "fixing": ("fixing",),
    "cup": ("cup",),
}

#: «Тех. вимоги» and the margins of the machine: always defined
TECH_VARS = ("bleed", "gap", "makeready", "margin")

#: every name the code cannot declare, besides the methods and Math
ALL_VARS = (*(v for names in PARAM_VARS.values() for v in names), *TECH_VARS)

SIZE_LABEL = {"width": "Ширина", "height": "Висота", "diameter": "Діаметр", "radius": "Радіус кутів"}
PLACE_LABEL = {"front": "Перед", "back": "Спина", "sleeveLeft": "Рукав лівий", "sleeveRight": "Рукав правий", "wrap": "Чашка", "face": "Полотно"}


def get_param(p: Product, type: str) -> Any:
    """the parameter of the product, or None"""
    return next((x for x in p.params if x.type == type), None)
