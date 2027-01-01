"""What is inside an uploaded picture, PDF, SVG or font. Plain functions over files: they are slow, call them in a thread."""
import io
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional
from xml.etree import ElementTree

import numpy as np
import pypdfium2
import resvg_py
from fontTools.ttLib import TTFont
from PIL import Image, ImageCms, ImageOps

FORMATS = ("png", "jpg", "jpeg", "webp", "pdf", "svg")
VECTOR = ("pdf", "svg")
# the longer side of what the editor shows
PREVIEW_PX = 1600
# a bigger picture is not opened: A0 at 300 dpi has 140 megapixels
Image.MAX_IMAGE_PIXELS = 200_000_000
# the background is removed from at most so many pixels of the longer side
CUT_PX = 4000
MM = 25.4
CSS_DPI = 96
# pdfium works in one thread only
PDFIUM = threading.Lock()


class Unreadable(Exception):
    """The text is shown to the person."""


@dataclass
class Picture:
    preview: bytes
    px: Optional[tuple[int, int]] = None
    mm: Optional[tuple[float, float]] = None
    pages: int = 1
    color: str = ""
    empty: bool = False
    warnings: list[str] = field(default_factory=list)


def _webp(im: Image.Image) -> bytes:
    out = io.BytesIO()
    im.save(out, "WEBP", quality=88, method=4)
    return out.getvalue()


def png(im: Image.Image) -> bytes:
    out = io.BytesIO()
    im.save(out, "PNG")
    return out.getvalue()


def _empty(im: Image.Image) -> bool:
    return "A" in im.getbands() and im.getchannel("A").getextrema()[1] == 0


def _screen(im: Image.Image) -> Image.Image:
    """RGB or RGBA, as a browser shows it."""
    if im.mode in ("RGB", "RGBA"):
        return im
    if im.mode == "CMYK":
        profile = im.info.get("icc_profile")
        if profile:
            try:
                return ImageCms.profileToProfile(im, io.BytesIO(profile), ImageCms.createProfile("sRGB"), outputMode="RGB")
            except (ImageCms.PyCMSError, OSError):
                pass
        return im.convert("RGB")
    if im.mode.startswith("I"):
        # 16 bits of grey
        return Image.fromarray((np.asarray(im).astype(np.float64) / 257).clip(0, 255).astype(np.uint8)).convert("RGB")
    return im.convert("RGBA" if "transparency" in im.info or "A" in im.getbands() else "RGB")


COLOR = {"CMYK": "CMYK", "L": "Сірий", "LA": "Сірий", "1": "Чорно-білий"}


def open_raster(path: Path, max_px: int = 0) -> tuple[Image.Image, tuple[int, int], str]:
    """The picture for the screen, its real size turned as the camera says, its colours."""
    try:
        with Image.open(path, formats=("PNG", "JPEG", "WEBP")) as im:
            color = "Сірий" if im.mode.startswith("I") else COLOR.get(im.mode, "RGB")
            w, h = im.size
            if w * h > Image.MAX_IMAGE_PIXELS:
                raise Unreadable("Зображення завелике: до 200 мегапікселів")
            if im.getexif().get(0x0112) in (5, 6, 7, 8):
                w, h = h, w
            if max_px:
                im.draft(None, (max_px, max_px))
            im = _screen(ImageOps.exif_transpose(im))
            if max_px:
                im.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
            return im, (w, h), color
    except Image.DecompressionBombError:
        raise Unreadable("Зображення завелике: до 200 мегапікселів")
    except (OSError, SyntaxError, ValueError):
        raise Unreadable("Не вдалося прочитати файл. Збережіть його ще раз як PNG або JPG.")


def _pdf(path: Path) -> Picture:
    try:
        with PDFIUM:
            doc = pypdfium2.PdfDocument(path)
            try:
                page = doc[0]
                w, h = page.get_size()
                # white paper is not a part of the design
                im = page.render(scale=PREVIEW_PX / max(w, h, 1), fill_color=(255, 255, 255, 0), rev_byteorder=True).to_pil().convert("RGBA")
                pages = len(doc)
            finally:
                doc.close()
    except (pypdfium2.PdfiumError, IndexError):
        raise Unreadable("Не вдалося прочитати PDF. Можливо, він захищений паролем.")
    warnings = [f"Сторінок у файлі: {pages}, береться перша"] if pages > 1 else []
    return Picture(_webp(im), mm=(w / 72 * MM, h / 72 * MM), pages=pages, empty=_empty(im), warnings=warnings)


def pdf_sizes(path: Path, most: int) -> list[tuple[float, float]]:
    """The size of each of the first `most` pages, in millimetres."""
    try:
        with PDFIUM:
            doc = pypdfium2.PdfDocument(path)
            try:
                return [tuple(x / 72 * MM for x in doc[i].get_size()) for i in range(min(len(doc), most))]
            finally:
                doc.close()
    except (pypdfium2.PdfiumError, IndexError):
        raise Unreadable("Не вдалося прочитати PDF. Можливо, він захищений паролем.")


def pdf_page(path: Path, n: int) -> bytes:
    """Page `n`, the first is 1, as a picture."""
    try:
        with PDFIUM:
            doc = pypdfium2.PdfDocument(path)
            try:
                page = doc[n - 1]
                w, h = page.get_size()
                return _webp(page.render(scale=PREVIEW_PX / max(w, h, 1), rev_byteorder=True).to_pil())
            finally:
                doc.close()
    except (pypdfium2.PdfiumError, IndexError):
        raise Unreadable("Не вдалося прочитати сторінку PDF")


UNITS = {"": 1, "px": 1, "mm": CSS_DPI / MM, "cm": CSS_DPI / 2.54, "in": CSS_DPI, "pt": CSS_DPI / 72, "pc": CSS_DPI / 6}


def _length(x: Optional[str]) -> Optional[float]:
    m = re.fullmatch(r"\s*([\d.]+(?:e[+-]?\d+)?)\s*([a-z]*)\s*", x or "", re.I)
    try:
        return float(m[1]) * UNITS[m[2].lower()] or None if m else None
    except (KeyError, ValueError):
        return None


def _svg_text(path: Path) -> tuple[str, tuple[float, float], list[str]]:
    """Without links to other files, its size in css pixels, what may look wrong."""
    try:
        root = ElementTree.parse(path).getroot()
    except (ElementTree.ParseError, ValueError, LookupError):
        raise Unreadable("Не вдалося прочитати SVG")
    if root.tag.rpartition("}")[2] != "svg":
        raise Unreadable("Не вдалося прочитати SVG")
    warnings = []
    for el in root.iter():
        for key, value in list(el.attrib.items()):
            if key.rpartition("}")[2] == "href" and not value.strip().startswith(("#", "data:")):
                del el.attrib[key]
                if str(el.tag).endswith("image"):
                    warnings.append("Зображення за посиланням не вкладено у файл")
        if str(el.tag).endswith(("}text", "}tspan")) and (el.text or "").strip():
            warnings.append("Текст не переведено в криві")
    w, h = _length(root.get("width")), _length(root.get("height"))
    box = [float(x) for x in re.findall(r"-?[\d.]+(?:e[+-]?\d+)?", root.get("viewBox") or "", re.I)] if root.get("viewBox") else []
    if len(box) == 4 and box[2] > 0 and box[3] > 0:
        k = box[2] / box[3]
        w, h = w or (h * k if h else box[2]), h or (w / k if w else box[3])
    w, h = w or 300, h or 150
    # the renderer needs both
    root.set("width", f"{w}")
    root.set("height", f"{h}")
    ElementTree.register_namespace("", "http://www.w3.org/2000/svg")
    return ElementTree.tostring(root, encoding="unicode"), (w, h), list(dict.fromkeys(warnings))


def _svg(path: Path) -> Picture:
    text, (w, h), warnings = _svg_text(path)
    k = PREVIEW_PX / max(w, h)
    try:
        data = resvg_py.svg_to_bytes(svg_string=text, width=max(1, round(w * k)), height=max(1, round(h * k)))
        im = Image.open(io.BytesIO(bytes(data))).convert("RGBA")
    except Exception:  # the renderer has no error type of its own
        raise Unreadable("Не вдалося прочитати SVG")
    return Picture(_webp(im), mm=(w * MM / CSS_DPI, h * MM / CSS_DPI), color="RGB", empty=_empty(im), warnings=warnings)


def read_picture(path: Path, ext: str) -> Picture:
    if ext == "pdf":
        return _pdf(path)
    if ext == "svg":
        return _svg(path)
    im, px, color = open_raster(path, PREVIEW_PX)
    return Picture(_webp(im), px=px, color=color, empty=_empty(im))


# ---------------------------------------------------------------- background

# how far a colour may be from the corners; the same rule as admin-v2 mocks/cutBackground.ts
NEAR = 42


def _reach(near: np.ndarray, seen: np.ndarray) -> np.ndarray:
    """Spreads `seen` along the unbroken runs of `near` in every row."""
    runs = np.cumsum(~near, axis=1, dtype=np.int32) + np.arange(len(near), dtype=np.int32)[:, None] * (near.shape[1] + 1)
    hit = np.zeros(len(near) * (near.shape[1] + 1) + 1, dtype=bool)
    hit[runs[seen]] = True
    return near & hit[runs]


def cut_background(im: Image.Image) -> Optional[Image.Image]:
    """Clears what touches the edges and is close to the colour of the corners. None — there is no plain background."""
    data = np.array(im.convert("RGBA"))
    near = data[..., 3] < 16
    for c in {tuple(int(v) for v in data[y, x, :3]) for y in (0, -1) for x in (0, -1)}:
        near |= sum((data[..., i].astype(np.int32) - c[i]) ** 2 for i in range(3)) < NEAR**2
    seen = np.zeros_like(near)
    seen[0], seen[-1], seen[:, 0], seen[:, -1] = near[0], near[-1], near[:, 0], near[:, -1]
    count = -1
    while count != (now := int(seen.sum())):
        count = now
        seen = _reach(near.T, _reach(near, seen).T).T
    if not 0.02 <= count / near.size <= 0.98:
        return None
    data[seen, 3] = 0
    return Image.fromarray(data, "RGBA")


# ---------------------------------------------------------------- fonts

STYLES = {
    100: "Надтонкий", 200: "Тонкий", 300: "Світлий", 400: "Звичайний", 500: "Середній", 600: "Напівжирний",
    700: "Жирний", 800: "Надзвичайно жирний", 900: "Чорний",
}
UKRAINIAN = "ҐґЄєІіЇїЖжЩщ"


@dataclass
class Font:
    name: str
    weight: int
    styles: str
    ukrainian: bool


def read_font(path: Path) -> Font:
    try:
        with TTFont(path, lazy=True, fontNumber=0) as f:
            names, cmap = f["name"], f.getBestCmap() or {}
            weight = round(int(f["OS/2"].usWeightClass) / 100) * 100 if "OS/2" in f else 400
            italic = bool("OS/2" in f and f["OS/2"].fsSelection & 1)
            name = str(names.getDebugName(16) or names.getDebugName(1) or "").strip()
            weights = [weight]
            if "fvar" in f:
                axis = next((a for a in f["fvar"].axes if a.axisTag == "wght"), None)
                weights = [w for w in STYLES if axis and axis.minValue <= w <= axis.maxValue] or weights
            f["head"], f["maxp"]
    except Exception:  # a broken file fails in many places of fontTools
        raise Unreadable("Не вдалося прочитати шрифт. Потрібен файл TTF, OTF, WOFF або WOFF2.")
    weight = min(max(weight, 100), 900)
    styles = [STYLES[min(max(w, 100), 900)] for w in (weights if len(weights) < 3 else [weights[0], weights[-1]])]
    text = (" – " if len(weights) > 2 else ", ").join([styles[0], *(s.lower() for s in styles[1:])])
    return Font(name[:100] or "Шрифт", weight, text + (", курсив" if italic else ""), all(ord(c) in cmap for c in UKRAINIAN))
