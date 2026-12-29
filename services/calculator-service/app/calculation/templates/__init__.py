"""Default code of the 7 templates, word for word from docs/admin-design/specs/16-cnst-formulas.md.

A template is only the start of a new product: changing it never changes the products that exist.
"""
from pathlib import Path

TEMPLATE_KEYS = ("sheet", "booklet", "sticker", "wide", "tshirt", "cup", "canvas")
TEMPLATE_CODE = {key: (Path(__file__).parent / f"{key}.js").read_text(encoding="utf-8") for key in TEMPLATE_KEYS}
