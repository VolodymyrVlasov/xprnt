"""The checks of one file: the built-in simple ones, or those of a connected program.

The built-in check reads only facts: the file opens and is not empty, its format, the size of a page, the resolution and
the colours of a picture. Fonts, ink coverage and the cut contour need a program; the log of the report says so.
"""
import json
from pathlib import Path
from typing import Any, Optional

from starlette.concurrency import run_in_threadpool

from src.models.module import FilePrograms
from src.services import pictures, programs

MM = 25.4
COLOR_LABEL = {"cmyk": "CMYK", "rgbToCmyk": "RGB → CMYK", "spot": "Spot"}
FORMAT_LABEL = {"pdf": "PDF", "tiff": "TIFF", "jpg": "JPG", "png": "PNG"}
FORMAT_OF = {"pdf": "pdf", "jpg": "jpg", "jpeg": "jpg", "png": "png", "tif": "tiff", "tiff": "tiff"}
NOT_READ = "Вбудована перевірка не дивиться шрифти, покриття фарбою, текст біля краю та контур порізки"
ANSWER_BYTES = 1_000_000


def check(name: str, expected: str, actual: str, status: str = "ok") -> dict:
    return {"name": name, "expected": expected, "actual": actual, "status": status}


def _mm(x: float) -> str:
    return f"{x:g}".replace(".", ",")


def _size(w: float, h: float) -> str:
    return f"{_mm(round(w, 1))} × {_mm(round(h, 1))} мм"


def _page_size(mm: tuple[float, float], item: tuple[float, float], tech: dict) -> dict:
    """The page against the item with its bleed, either way up."""
    bleed, tolerance = tech.get("bleedMm", 0), tech.get("sizeToleranceMm", 1) + 0.05
    want = (item[0] + 2 * bleed, item[1] + 2 * bleed)

    def fits(w: float, h: float) -> bool:
        return any(abs(mm[0] - a) <= tolerance and abs(mm[1] - b) <= tolerance for a, b in ((w, h), (h, w)))

    expected = f"{_size(*want)}, з вильотами" if bleed else _size(*want)
    return check("Розмір сторінки", expected, _size(*mm), "ok" if fits(*want) else "error")


def _dpi(dpi: float, tech: dict, low: float) -> dict:
    wanted = tech.get("minDpi", 300)
    # a pixel lost by rounding is not a lower quality
    dpi = round(dpi)
    status = "ok" if dpi >= wanted - 1 else "error" if dpi < low else "warn"
    return check("Якість зображень", f"від {wanted} dpi", f"{dpi} dpi", status)


def _color(color: str, tech: dict) -> Optional[dict]:
    if color not in ("RGB", "CMYK"):
        return None
    allowed = tech.get("colorModels") or ["cmyk"]
    expected = ", ".join(COLOR_LABEL.get(c, c) for c in allowed)
    if color == "CMYK":
        return check("Колірна модель", expected, color, "ok" if "cmyk" in allowed else "warn")
    status = "ok" if "rgbToCmyk" in allowed else "error"
    return check("Колірна модель", expected, color, status)


def read(path: Path, ext: str) -> pictures.Picture:
    return pictures.read_picture(path, ext)


async def built_in(path: Path, name: str, tech: dict, values: dict, item: Optional[tuple[float, float]], dpi: Optional[float], composed: bool) -> list[dict]:
    """`item` — the size of the item without bleed; `dpi` — counted by the editor for a picture it has placed;
    `composed` — the file is a part of a design made in the editor: its format and page are not those of the print."""
    ext = name.rpartition(".")[2].lower() if "." in name else ""
    out: list[dict] = []
    allowed = tech.get("formats") or []
    if allowed and not composed:
        ok = FORMAT_OF.get(ext) in allowed
        out.append(check("Формат файлу", ", ".join(FORMAT_LABEL.get(f, f) for f in allowed), ext.upper() or "невідомий", "ok" if ok else "warn"))
    if ext not in pictures.FORMATS:
        return out + [check("Вміст файлу", "PDF, PNG або JPG", f"{ext.upper() or 'файл'} не читається перевіркою", "warn")]
    try:
        p = await run_in_threadpool(read, path, ext)
    except pictures.Unreadable as e:
        return out + [check("Файл відкривається", "читається без помилок", str(e), "error")]
    out.append(check("Файл відкривається", "читається без помилок", "так"))
    if p.empty:
        out.append(check("Порожній файл", "є зображення", "порожньо", "error" if values.get("emptyFile", True) else "warn"))
    if p.pages > 1:
        out.append(check("Сторінок", "1", str(p.pages), "warn"))
    if p.mm and item and not composed:
        out.append(_page_size(p.mm, item, tech))
    if dpi is None and p.px and item and not composed:
        bleed = tech.get("bleedMm", 0)
        side = sorted((item[0] + 2 * bleed, item[1] + 2 * bleed))
        px = sorted(p.px)
        dpi = min(px[0] / side[0], px[1] / side[1]) * MM
    if dpi is not None:
        out.append(_dpi(dpi, tech, float(values.get("lowDpi", 150))))
    if colour := _color(p.color, tech):
        out.append(colour)
    for w in p.warnings:
        if not w.startswith("Сторінок"):
            out.append(check("Вміст файлу", "без зауважень", w, "warn"))
    return out


async def by_program(p: FilePrograms, path: Path, name: str, context: dict) -> tuple[list[dict], list[str]]:
    """POST /process → {"checks": [{name, expected, actual, status}], "log": [str]}. Raises Refused or Silent."""
    with programs.folder() as tmp:
        to = Path(tmp) / "answer"
        await programs.process(p, path, name, p.values, context, to)
        wrong = programs.Refused(f"«{p.name}» відповіла не за правилами")
        if to.stat().st_size > ANSWER_BYTES:
            raise wrong
        try:
            body: Any = json.loads(to.read_bytes())
            found = [
                check(str(c["name"])[:80], str(c.get("expected", ""))[:200], str(c.get("actual", ""))[:200], c["status"])
                for c in body["checks"][:50]
                if c["status"] in ("ok", "warn", "error")
            ]
            if len(found) != len(body["checks"][:50]):
                raise wrong
            return found, [str(x)[:300] for x in body.get("log", [])][:100]
        except (ValueError, KeyError, TypeError, AttributeError):
            raise wrong
