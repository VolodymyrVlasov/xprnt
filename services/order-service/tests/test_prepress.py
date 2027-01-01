"""«Префлайт» and «Імпозинг»: the files of the sold lines are checked and laid out by the server."""
import io
import zipfile

import httpx
import pytest
from PIL import Image

from src.models.module import FilePrograms
from src.models.prepress import ItemChecks, ItemLayouts
from src.schemas.constructor import CalculatedLine
from src.services import connections, orders, prepress
from tests.conftest import staff_of
from tests.test_designs import pdf, picture
from tests.test_orders import Shop, line, shop  # noqa: F401  the shop of the orders

PART = {
    "title": None, "sheetW": 320, "sheetH": 450, "cols": 3, "rows": 7, "itemW": 90, "itemH": 50, "bleed": 2, "gap": 2,
    "shape": "rect", "radius": 0, "grid": False, "backing": 0, "fold": None, "perSheet": 21, "sheets": 50,
}
# 94 × 54 mm at 300 dpi and at about 80
GOOD, LOW = (1110, 638), (300, 172)


@pytest.fixture(autouse=True)
def calculator(monkeypatch):
    async def answer(_, product_id, values):
        calc = {"total": values["price"], "sheets": [] if values.get("roll") else [PART]}
        return CalculatedLine(
            product_id=product_id, product_name="", template_key="sheet", unit="шт", qty=values["quantity"], price=values["price"],
            materials=[], consumption=[], minutes=0, work={"steps": [], "dryHours": 0}, calc=calc,
        )
    monkeypatch.setattr(orders, "calculate_line", answer)


async def stored(api, boss, name="visit.jpg", data=None) -> dict:
    data = data or picture("JPEG", size=GOOD)
    r = await api.post("/orders/files", files={"file": (name, data, "application/octet-stream")}, headers=boss)
    assert r.status_code == 201, r.text
    return {**r.json(), "preflight": None}


def sold(*files, **x) -> dict:
    values = {"quantity": 1000, "price": 1200, "size": {"width": 90, "height": 50}, **x.pop("values", {})}
    names = {"layout": files[0]["name"], "layoutUrl": files[0]["url"]} if files else {"layout": None}
    return line(name="Візитки, крейда", config={"values": values, "files": list(files)}, files=names, **x)


async def work(api) -> None:
    await prepress.run_once(api.sessions)


async def test_a_good_file_is_checked_and_laid_out(api, boss, shop):
    o = await shop.order(items=[sold(await stored(api, boss))])
    assert (await shop("GET", "/preflight?tab=all"))["total"] == 0
    await work(api)
    rows = (await shop("GET", "/preflight?tab=all"))["items"]
    assert [(r["id"], r["state"], r["file"], r["profile"], r["open"]) for r in rows] == [("O-0001-1", "ok", "visit.jpg", "Базовий профіль", True)]
    report = await shop("GET", "/preflight/O-0001-1")
    assert report["result"] == "ok" and {c["status"] for c in report["checks"]} == {"ok"}
    assert [c["actual"] for c in report["checks"] if c["name"] == "Якість зображень"] == ["300 dpi"]
    assert (await shop("GET", f"/orders/{o['number']}"))["items"][0]["preflightOk"] is True

    # nothing is laid out until the order is in work
    assert (await shop("GET", "/imposition?tab=all"))["total"] == 0
    await shop("POST", "/orders/O-0001/payments", {"key": "k", "method": "bank", "amount": 1200}, 201)
    await work(api)
    page = await shop("GET", "/imposition?tab=queue")
    row = page["items"][0]
    assert (row["state"], row["sheet"]["id"], row["layout"]["per_sheet"], row["layout"]["sheets"]) == ("ready", "sra3", 21, 50)
    assert page["counts"] == {"queue": 1, "attention": 0}
    doc = await shop("GET", "/orders/O-0001")
    assert doc["items"][0]["imposeOk"] is True and doc["print_block"] is None
    r = await shop("GET", "/imposition/O-0001-1")
    assert (r["per_sheet"], r["done"], r["files"]) == (21, None, [])

    # other parameters, chosen by hand
    setup = await shop("GET", "/imposition/O-0001-1/setup")
    assert (setup["calcSheets"], setup["params"]) == (50, {"sheetId": "sra3", "gapMm": 2, "turn": "auto", "overs": 2})
    wider = {**setup["params"], "sheetId": "sra3plus", "overs": 5}
    assert (await shop("POST", "/imposition/O-0001-1/preview", wider))["layout"]["sheet"]["name"] == "SRA3+"
    changed = await shop("PUT", "/imposition/O-0001-1/params", wider)
    assert (changed["sheet"]["id"], changed["layout"]["overs"]) == ("sra3plus", 5)
    assert (await shop("GET", "/imposition/O-0001-1"))["done"]["by"]
    assert await shop.no("PUT", "/imposition/O-0001-1/params", {**wider, "sheetId": "a0"}) == (422, "Не вміщується на аркуш")
    # once more: the parameters stay
    assert (await shop("POST", "/imposition/O-0001-1/run"))["sheet"]["id"] == "sra3plus"
    events = (await shop("GET", "/orders/O-0001/history"))["events"]
    assert [e["link"] for e in events if e.get("link")] == ["/imposition/O-0001-1"] * 2


async def test_an_error_stops_printing_until_it_is_solved(api, boss, shop):
    await shop.order(items=[sold(await stored(api, boss, data=picture("JPEG", size=LOW)))])
    await work(api)
    assert (await shop("GET", "/preflight/count"))["count"] == 1
    row = (await shop("GET", "/preflight"))["items"][0]
    assert row["state"] == "error" and row["issues"][0]["name"] == "Якість зображень"
    await shop("POST", "/orders/O-0001/payments", {"key": "k", "method": "bank", "amount": 1200}, 201)
    await work(api)
    assert (await shop("GET", "/imposition?tab=attention"))["items"][0]["problem"] == "помилка префлайту"
    assert (await shop.no("GET", "/imposition/O-0001-1"))[0] == 404

    _, h = await staff_of(api, boss, "prepress")
    printer = Shop(api, h)
    assert await printer.no("PUT", "/orders/O-0001/status", {"status": "printing"}) == (409, "Помилка префлайту: виріб 1")
    assert (await printer.no("POST", "/preflight/O-0001-1/approve", {"reason": "ок"}))[0] == 422
    approved = await printer("POST", "/preflight/O-0001-1/approve", {"reason": "Клієнт погодив"})
    assert approved["state"] == "approved" and approved["approved"]["reason"] == "Клієнт погодив"
    await work(api)
    assert (await printer("GET", "/imposition/O-0001-1"))["per_sheet"] == 21
    assert (await printer("PUT", "/orders/O-0001/status", {"status": "printing"}))["status"] == "printing"
    assert await printer.no("POST", "/preflight/O-0001-1/check") == (409, "Замовлення вже друкується")


async def test_replace_and_check_again(api, boss, shop):
    await shop.order(items=[sold(await stored(api, boss, data=picture("JPEG", size=LOW)))])
    await work(api)
    r = await api.post("/preflight/O-0001-1/file", files={"file": ("new.jpg", picture("JPEG", size=GOOD), "image/jpeg")}, headers=boss)
    assert r.status_code == 200, r.text
    assert (r.json()["state"], r.json()["file"]) == ("ok", "new.jpg")
    it = (await shop("GET", "/orders/O-0001"))["items"][0]
    assert it["files"]["layout"] == "new.jpg" and it["preflightOk"] is True
    assert (await shop("POST", "/preflight/O-0001-1/check"))["state"] == "ok"
    # saving the lines again, unchanged, keeps the answer
    body = {k: it[k] for k in ("id", "name", "params", "qty", "unit", "price", "discount", "productId", "config", "files")}
    await shop("PUT", "/orders/O-0001/items", {"items": [{**body, "preflightOk": False}]})
    assert (await shop("GET", "/preflight?tab=all"))["items"][0]["state"] == "ok"
    assert (await shop("GET", "/orders/O-0001"))["items"][0]["preflightOk"] is True


async def test_pdf_size_and_a_design_of_the_editor(api, boss, shop):
    # pdf() is 100 × 50 mm: not 94 × 54
    wrong = await stored(api, boss, "a.pdf", pdf())
    design = await api.post("/designs/files", files={"file": ("logo.png", picture(), "image/png")}, headers=boss)
    fid = design.json()["id"]
    drawn = line(
        config={"values": {"quantity": 10, "price": 100, "design": {"layouts": [{"files": [{"id": fid, "dpi": 90}]}]}}},
        files={"layout": "logo.png", "layouts": [{"label": "Перед", "original": "logo.png", "name": "", "id": fid}]},
    )
    await shop.order(items=[sold(wrong), drawn, sold()])
    await work(api)
    rows = {r["id"]: r for r in (await shop("GET", "/preflight?tab=all"))["items"]}
    # the line without a file is not checked
    assert set(rows) == {"O-0001-1", "O-0001-2"}
    assert [i["name"] for i in rows["O-0001-1"]["issues"]] == ["Порожній файл", "Розмір сторінки"]
    assert [(i["name"], i["actual"]) for i in rows["O-0001-2"]["issues"]] == [("Якість зображень", "90 dpi")]
    r = await api.post("/preflight/O-0001-2/file", files={"file": ("x.png", picture(), "image/png")}, headers=boss)
    assert r.status_code == 409


async def test_lines_sold_before_stay_as_they_are(api, boss, shop):
    await shop.order(items=[sold(await stored(api, boss, data=picture("JPEG", size=LOW)), values={"roll": True})])
    async with api.sessions() as db:
        for row in (await db.execute(ItemChecks.__table__.select())).all():
            await db.delete(await db.get(ItemChecks, row.itemId))
        await db.commit()
    await shop("POST", "/orders/O-0001/payments", {"key": "k", "method": "bank", "amount": 1200}, 201)
    await work(api)
    assert (await shop("GET", "/preflight?tab=all"))["total"] == 0
    # a roll is not laid on sheets
    assert (await shop("GET", "/imposition?tab=all"))["total"] == 0
    doc = await shop("GET", "/orders/O-0001")
    assert doc["print_block"] is None and doc["items"][0]["imposeOk"] is False


async def test_base_profile_and_rights(api, boss, shop):
    base = (await shop("GET", "/preflight/profiles"))[0]
    assert (base["productId"], base["name"]) == (None, "Базовий профіль")
    await shop("PUT", "/preflight/profiles/base", {**base["tech"], "minDpi": 200})
    assert (await shop("GET", "/preflight/profiles"))[0]["tech"]["minDpi"] == 200
    assert (await shop.no("PUT", "/preflight/profiles/base", {**base["tech"], "formats": []}))[0] == 422
    _, h = await staff_of(api, boss, "manager")
    manager = Shop(api, h)
    await shop.order(items=[sold(await stored(api, boss))])
    await work(api)
    assert (await manager.no("GET", "/preflight"))[0] == 403
    assert (await manager.no("POST", "/preflight/O-0001-1/check"))[0] == 403
    assert (await manager("GET", "/preflight/O-0001-1"))["result"] == "ok"
    assert (await api.get("/preflight/O-0001-1")).status_code == 403


@pytest.fixture
def programs(monkeypatch):
    """Programs at http://pre.test and http://imp.test."""
    state = {"down": False, "asked": []}
    z = io.BytesIO()
    with zipfile.ZipFile(z, "w") as f:
        f.writestr("sheet.pdf", b"%PDF-1.4")
        f.writestr("../cut.plt", b"IN;")

    def reply(r: httpx.Request) -> httpx.Response:
        if state["down"]:
            raise httpx.ConnectError("no")
        r.read()
        state["asked"].append(r.url.host)
        if r.url.host == "pre.test":
            return httpx.Response(200, json={"checks": [{"name": "Шрифти", "expected": "у кривих", "actual": "не вкладено", "status": "warn"}]})
        return httpx.Response(200, content=z.getvalue(), headers={"content-type": "application/zip"})

    monkeypatch.setattr(connections, "client", lambda *_: httpx.AsyncClient(transport=httpx.MockTransport(reply)))
    return state


async def connect(api, shop) -> None:
    await shop("GET", "/modules")
    async with api.sessions() as db:
        for place, host in (("preflight", "pre.test"), ("imposition", "imp.test")):
            builtin = await db.get(FilePrograms, place)
            builtin.enabled = False
            db.add(FilePrograms(
                id=host, name=host, version="1", place=place, params=[], values={}, builtin=False, source=f"http://{host}",
                enabled=True, answers=True,
            ))
        await db.commit()


async def test_connected_programs(api, boss, shop, programs):
    await connect(api, shop)
    await shop.order(items=[sold(await stored(api, boss))])
    programs["down"] = True
    await work(api)
    row = (await shop("GET", "/preflight"))["items"][0]
    assert row["state"] == "error" and "не відповідає" in row["issues"][0]["actual"]
    programs["down"] = False
    # asked again by itself, when its time comes
    await work(api)
    assert programs["asked"] == []
    async with api.sessions() as db:
        for r in (await db.execute(ItemChecks.__table__.select())).all():
            (await db.get(ItemChecks, r.itemId)).retry_at = prepress.utcnow()
        await db.commit()
    await work(api)
    assert (await shop("GET", "/preflight?tab=warnings"))["items"][0]["issues"][0]["name"] == "Шрифти"

    await shop("POST", "/orders/O-0001/payments", {"key": "k", "method": "bank", "amount": 1200}, 201)
    assert (await shop("GET", "/orders/O-0001"))["print_block"]["text"] == "Немає спуску для всіх виробів"
    await work(api)
    assert programs["asked"] == ["pre.test", "imp.test"]
    r = await shop("GET", "/imposition/O-0001-1")
    assert [(f["label"], f["name"].rpartition(".")[2]) for f in r["files"]] == [("Спуск", "pdf"), ("Файл порізки", "plt")]
    assert (await api.get(r["files"][1]["url"].removeprefix("/api/v1"))).content == b"IN;"
    doc = await shop("GET", "/orders/O-0001")
    assert doc["print_block"] is None and doc["items"][0]["files"]["imposition"].endswith(".pdf")


async def test_a_module_switched_off_checks_nothing(api, boss, shop):
    await shop("GET", "/modules")
    async with api.sessions() as db:
        for place in ("preflight", "imposition"):
            (await db.get(FilePrograms, place)).enabled = False
        await db.commit()
    await shop.order(items=[sold(await stored(api, boss))])
    await shop("POST", "/orders/O-0001/payments", {"key": "k", "method": "bank", "amount": 1200}, 201)
    await work(api)
    assert (await shop("GET", "/preflight?tab=all"))["total"] == 0
    assert (await shop("GET", "/orders/O-0001"))["print_block"] is None
    async with api.sessions() as db:
        assert (await db.execute(ItemLayouts.__table__.select())).all() == []
    assert await shop.no("POST", "/preflight/O-0001-1/check") == (409, "Модуль перевірки файлів вимкнено")


async def test_the_report_shows_the_pages_of_the_files(api, boss, shop):
    good, low = await stored(api, boss), await stored(api, boss, "back.jpg", picture("JPEG", size=LOW))
    await shop.order(items=[sold(good, low)])
    await work(api)
    report = await shop("GET", "/preflight/O-0001-1")
    assert report["frame"] == {"w": 90, "h": 50, "bleed": 2, "safe": 2}
    assert [(f["name"], f["url"]) for f in report["files"]] == [("visit.jpg", good["url"]), ("back.jpg", low["url"])]
    front, back = report["pages"]
    assert (front["label"], front["preview"], front["mm"], front["problems"]) == ("visit.jpg", f"{good['url']}/pages/1", None, [])
    assert [(c["name"], c["status"]) for c in back["problems"]] == [("Якість зображень", "error")]
    # opened by the address alone, as a picture in a page is
    r = await api.get(front["preview"].removeprefix("/api/v1"))
    assert r.status_code == 200 and r.headers["content-type"] == "image/webp"
    assert (await api.get(f"{good['url'].removeprefix('/api/v1')}/pages/2")).status_code == 404


async def test_each_page_of_a_pdf_has_its_preview(api, boss, shop):
    one, two = Image.new("RGB", (94, 54), "white"), Image.new("RGB", (94, 54), "red")
    out = io.BytesIO()
    one.save(out, "PDF", resolution=25.4, save_all=True, append_images=[two])
    file = await stored(api, boss, "visit.pdf", out.getvalue())
    await shop.order(items=[sold(file)])
    await work(api)
    pages = (await shop("GET", "/preflight/O-0001-1"))["pages"]
    assert [(p["label"], p["mm"]) for p in pages] == [("visit.pdf, с. 1", {"w": 94.0, "h": 54.0}), ("visit.pdf, с. 2", {"w": 94.0, "h": 54.0})]
    r = await api.get(pages[1]["preview"].removeprefix("/api/v1"))
    assert r.status_code == 200 and r.headers["content-type"] == "image/webp"
    assert (await api.get(f"{file['url'].removeprefix('/api/v1')}/pages/3")).status_code == 404
