"""How a line lies on a sheet. The built-in way starts from the calculator of the line and counts again when the
parameters are changed; files for the press and the plotter come only from a connected program."""
import math
from typing import Optional

MARGIN = 5
# formats of the machine; SRA3 is the usual sheet of the materials
SHEETS = [
    {"id": "sra3", "name": "SRA3", "w": 320, "h": 450},
    {"id": "sra3plus", "name": "SRA3+", "w": 330, "h": 487},
    {"id": "a3", "name": "A3", "w": 297, "h": 420},
]


def _calc(config: Optional[dict]) -> dict:
    return (config or {}).get("calc") or {}


def parts_of(config: Optional[dict]) -> list[dict]:
    """The sheet plans of the calculator; empty — the line is not printed on sheets."""
    return [p for p in _calc(config).get("sheets") or [] if p.get("sheetW") and p.get("sheetH") and p.get("sheets")]


def main_part(parts: list[dict]) -> dict:
    return max(parts, key=lambda p: p["sheets"])


def sheets_of(part: dict) -> list[dict]:
    own = next((s for s in SHEETS if {s["w"], s["h"]} == {part["sheetW"], part["sheetH"]}), None)
    if own:
        return SHEETS
    name = f"{part['sheetW']:g} × {part['sheetH']:g}"
    return [{"id": "own", "name": name, "w": part["sheetW"], "h": part["sheetH"]}, *SHEETS]


def _sheet_of(part: dict) -> dict:
    return next(s for s in sheets_of(part) if {s["w"], s["h"]} == {part["sheetW"], part["sheetH"]})


def defaults(part: dict, tech: dict) -> dict:
    return {
        "sheetId": _sheet_of(part)["id"], "gapMm": part.get("gap", 0),
        "turn": "auto" if tech.get("rotate", True) else "straight", "overs": int(tech.get("makeready", 0)),
    }


def _size(part: dict, config: Optional[dict]) -> tuple[float, float]:
    """The item as it is ordered, not as the calculator has turned it."""
    w, h = part["itemW"], part["itemH"]
    size = ((config or {}).get("values") or {}).get("size") or {}
    if abs((size.get("width") or 0) - h) < 0.01 and abs((size.get("height") or 0) - w) < 0.01:
        return h, w
    return w, h


def _fit(usable: float, size: float, gap: float) -> int:
    return math.floor((usable + gap) / (size + gap) + 1e-9) if size > 0 and usable >= size else 0


def layout_of(config: Optional[dict], qty: int, tech: dict, p: dict) -> Optional[dict]:
    """`SheetLayout`; None — the item does not fit the sheet."""
    parts = parts_of(config)
    if not parts:
        return None
    main = main_part(parts)
    sheet = next((s for s in sheets_of(main) if s["id"] == p["sheetId"]), None)
    if not sheet:
        return None
    grid = bool(main.get("grid"))
    # neighbours share the cut line: the bleed is only around the whole block
    bleed = 0 if grid else main.get("bleed", 0)
    gap = 0 if grid else p["gapMm"]
    margin = MARGIN + (main.get("bleed", 0) if grid else 0)
    base = defaults(main, tech)
    as_calculated = all(p[k] == base[k] for k in ("sheetId", "gapMm", "turn"))
    w, h = _size(main, config)
    if as_calculated:
        cols, rows, cell_w, cell_h = main["cols"], main["rows"], main["itemW"] + 2 * bleed, main["itemH"] + 2 * bleed
    else:
        a, b = w + 2 * bleed, h + 2 * bleed
        if p["turn"] == "turned":
            a, b = b, a
        uw, uh = sheet["w"] - 2 * margin, sheet["h"] - 2 * margin
        cols, rows, cell_w, cell_h = _fit(uw, a, gap), _fit(uh, b, gap), a, b
        if p["turn"] == "auto" and _fit(uw, b, gap) * _fit(uh, a, gap) > cols * rows:
            cols, rows, cell_w, cell_h = _fit(uw, b, gap), _fit(uh, a, gap), b, a
    per = cols * rows
    if not per:
        return None
    sets = max(1, int(((config or {}).get("values") or {}).get("sets") or 1))
    if len(parts) == 1:
        run = sets * math.ceil(max(1, qty) / sets / per)
    else:
        # a booklet: the calculator has counted every part with its spare sheets
        spare = int(tech.get("makeready", 0))
        run = 0
        for part in parts:
            sheets = math.ceil(part["sheets"])
            own = max(1, sheets - spare)
            run += math.ceil(own * main.get("perSheet", per) / per) if part is main else own
    printable = {"w": sheet["w"] - 2 * MARGIN, "h": sheet["h"] - 2 * MARGIN}
    return {
        "sheet": {"w": sheet["w"], "h": sheet["h"], "name": sheet["name"]},
        "printable": printable,
        "item_size": {"w": cell_w - 2 * bleed, "h": cell_h - 2 * bleed},
        "bleed": bleed,
        "gap": gap,
        "layout": {"cols": cols, "rows": rows, "rotated": abs(cell_w - (w + 2 * bleed)) > 0.01},
        "per_sheet": per,
        "sheets": run + p["overs"],
        "overs": p["overs"],
        "utilization": min(100, round(per * cell_w * cell_h / (printable["w"] * printable["h"]) * 1000) / 10),
        "round": main.get("shape") == "round",
    }


def calc_sheets(config: Optional[dict]) -> int:
    return math.ceil(sum(p["sheets"] for p in parts_of(config)))
