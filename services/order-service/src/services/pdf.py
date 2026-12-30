"""PDF files for letters. The panel prints its own sheets; a letter leaves without a browser, so its file is made here."""
from pathlib import Path
from typing import Any, Optional

from fpdf import FPDF

FONTS = Path(__file__).parent.parent / "fonts"


class Page(FPDF):
    def __init__(self, title: str) -> None:
        super().__init__(format="A4")
        self.add_font("text", "", FONTS / "DejaVuSans.ttf")
        self.add_font("text", "B", FONTS / "DejaVuSans-Bold.ttf")
        self.set_title(title)
        self.set_margins(20, 18, 15)
        self.set_auto_page_break(True, 18)
        self.add_page()

    def footer(self) -> None:
        self.set_y(-13)
        self.set_font("text", "", 8)
        self.cell(0, 5, f"{self.page_no()}", align="C")

    def say(self, text: str, size: float = 9.5, bold: bool = False, align: str = "J", gap: float = 1.5) -> None:
        self.set_font("text", "B" if bold else "", size)
        self.multi_cell(0, size * 0.5, text, align=align, new_x="LMARGIN", new_y="NEXT")
        self.ln(gap)


def _plain(pieces: list[dict]) -> str:
    return "".join(p["text"] for p in pieces).strip()


def sheet_pdf(sheet: dict[str, Any], sides: tuple[str, str] = ("Продавець", "Покупець")) -> bytes:
    """A contract or an addendum: the numbers are those of the panel."""
    title = _plain(sheet["title"])
    p = Page(title)
    p.say(title, 13, True, "C", 3)
    if sheet["city"] or sheet["date"]:
        p.set_font("text", "", 9.5)
        half = p.epw / 2
        p.cell(half, 6, sheet["city"] or "")
        p.cell(half, 6, sheet["date"] or "", align="R", new_x="LMARGIN", new_y="NEXT")
        p.ln(2)
    if intro := _plain(sheet["preamble"]):
        p.say(intro)
    for n, s in enumerate(sheet["sections"], 1):
        if p.will_page_break(18):
            p.add_page()
        p.ln(1.5)
        p.say(f"{n}. {s['title']}", 10.5, True, "L")
        for k, c in enumerate(s["clauses"], 1):
            p.say(f"{n}.{k}. {_plain(c)}")
    if sheet["signers"]:
        if p.will_page_break(35):
            p.add_page()
        p.ln(12)
        half = p.epw / 2
        for row in (sides, ("_" * 24, "_" * 24), tuple(sheet["signers"])):
            p.set_font("text", "", 9.5)
            for n, x in enumerate(row):
                p.set_xy(p.l_margin + n * half, p.get_y())
                p.cell(half, 6, x)
            p.ln(8)
    return bytes(p.output())


def invoice_pdf(v: dict[str, Any]) -> bytes:
    """An invoice for several orders: {title, seller, buyer, basis, head, rows, total, words}; every value is a text."""
    p = Page(v["title"])
    p.say(v["title"], 13, True, "L", 3)
    for label in ("seller", "buyer", "basis"):
        if v.get(label):
            p.say(v[label], align="L")
    p.ln(2)
    p.set_font("text", "", 8.5)
    with p.table(col_widths=(8, 24, 88, 15, 20, 25), text_align=("RIGHT", "LEFT", "LEFT", "RIGHT", "LEFT", "RIGHT"), line_height=5) as t:
        for row in (v["head"], *v["rows"]):
            t.row(row)
    p.ln(3)
    p.say(v["total"], 10.5, True, "R")
    if v.get("note"):
        p.say(v["note"], align="L")
    p.ln(10)
    p.say(f"{'_' * 24}  {v['signer']}", align="L")
    return bytes(p.output())


def file_name(title: str, ending: Optional[str] = "pdf") -> str:
    return f"{title.replace('/', '-')}.{ending}"
