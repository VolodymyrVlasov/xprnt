"""Product Designer and «Лекала»: files, modules, designs, fonts, templates."""
import io
import json
import time
import uuid

import httpx
import numpy as np
import pytest
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from PIL import Image, ImageDraw
from pypdf import PdfWriter

from src.schemas.design import Mark
from src.services import connections, pictures
from tests.conftest import staff_of
from tests.test_orders import calculator, line, shop  # noqa: F401  the shop of the orders


def picture(kind="PNG", size=(400, 300), back=(255, 255, 255), mode="RGB", **x) -> bytes:
    im = Image.new(mode, size, back)
    if mode == "RGB":
        ImageDraw.Draw(im).ellipse((100, 50, 300, 250), fill=(200, 30, 30))
    out = io.BytesIO()
    im.save(out, kind, **x)
    return out.getvalue()


def pdf(pages=1) -> bytes:
    w = PdfWriter()
    for _ in range(pages):
        w.add_blank_page(width=283.46, height=141.73)
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def font(letters: str) -> bytes:
    f = FontBuilder(1000)
    names = [".notdef"] + [f"g{ord(c)}" for c in letters]
    f.setupGlyphOrder(names)
    f.setupCharacterMap({ord(c): f"g{ord(c)}" for c in letters})
    f.setupGlyf({n: TTGlyphPen(None).glyph() for n in names})
    f.setupHorizontalMetrics({n: (500, 0) for n in names})
    f.setupHorizontalHeader(ascent=800, descent=-200)
    f.setupNameTable({"familyName": "Тестова Гарнітура", "styleName": "Bold"})
    f.setupOS2(usWeightClass=700)
    f.setupPost()
    out = io.BytesIO()
    f.save(out)
    return out.getvalue()


async def send(api, headers, path, name, data, type_="application/octet-stream"):
    return await api.post(path, files={"file": (name, data, type_)}, headers=headers)


async def upload(api, headers, name="logo.png", data=None) -> dict:
    r = await send(api, headers, "/designs/files", name, data or picture())
    assert r.status_code == 201, r.text
    return r.json()


async def shown(api, url: str) -> Image.Image:
    r = await api.get(url.removeprefix("/api/v1"))
    assert r.status_code == 200, r.text
    return Image.open(io.BytesIO(r.content))


async def test_files_keep_the_original_and_show_a_preview(api, boss):
    f = await upload(api, boss, data=picture(size=(4000, 3000)))
    assert (f["name"], f["pxW"], f["pxH"], f["wMm"]) == ("logo.png", 4000, 3000, None)
    im = await shown(api, f["url"])
    assert (im.format, im.size) == ("WEBP", (1600, 1200))
    # the address of the preview says nothing about the original
    assert f["id"] not in f["url"]
    assert (await api.get(f"/files/{f['id']}")).status_code == 404
    assert (await api.get(f"/designs/files/{f['id']}/original")).status_code == 403
    r = await api.get(f"/designs/files/{f['id']}/original", headers=boss)
    assert r.content == picture(size=(4000, 3000)) and "attachment" in r.headers["content-disposition"]
    assert (await api.post(f"/designs/files/{f['id']}/preflight", headers=boss)).json() == {"ok": True, "colorModel": "RGB", "pages": 1, "warnings": []}
    assert [x["id"] for x in (await api.get("/designs/files", headers=boss)).json()] == [f["id"]]


async def test_what_is_read_from_a_file(api, boss):
    p = await upload(api, boss, "Макет.pdf", pdf(2))
    assert (p["pxW"], p["wMm"], p["hMm"]) == (None, 100, 50)
    check = lambda f: api.post(f"/designs/files/{f['id']}/preflight", headers=boss)  # noqa: E731
    assert (await check(p)).json() == {"ok": False, "colorModel": "", "pages": 2, "warnings": ["Порожнє зображення", "Сторінок у файлі: 2, береться перша"]}
    svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="50mm" viewBox="0 0 100 50"><rect width="100" height="50" fill="#00f"/><text>x</text><image xlink:href="/etc/hostname" width="5" height="5"/></svg>'
    s = await upload(api, boss, "a.svg", svg.encode())
    assert (s["wMm"], s["hMm"]) == (50, 25)
    assert (await shown(api, s["url"])).convert("RGB").getpixel((5, 5))[2] > 240
    assert (await check(s)).json()["warnings"] == ["Текст не переведено в криві", "Зображення за посиланням не вкладено у файл"]
    j = await upload(api, boss, "a.JPG", picture("JPEG", mode="CMYK", back=(0, 0, 0, 0)))
    assert (await check(j)).json()["colorModel"] == "CMYK"
    turned = Image.Exif()
    turned[0x0112] = 6
    t = await upload(api, boss, "t.jpg", picture("JPEG", exif=turned))
    assert (t["pxW"], t["pxH"]) == (300, 400) and (await shown(api, t["url"])).size == (300, 400)


async def test_wrong_files(api, boss, tmp_path):
    before = len(list(tmp_path.iterdir()))
    for name, data, text in (
        ("a.docx", b"x", "Формат DOCX не підтримується. Збережіть файл як PDF."),
        ("a.png", b"x", "Не вдалося прочитати файл. Збережіть його ще раз як PNG або JPG."),
        ("a.pdf", b"%PDF-", "Не вдалося прочитати PDF. Можливо, він захищений паролем."),
        ("a.svg", b"<html/>", "Не вдалося прочитати SVG"),
    ):
        r = await send(api, boss, "/designs/files", name, data)
        assert (r.status_code, r.json()["detail"]) == (422, text)
    assert len(list(tmp_path.iterdir())) == before


async def test_background(api, boss):
    f = await upload(api, boss)
    url = (await api.post(f"/designs/files/{f['id']}/remove-background", headers=boss)).json()["url"]
    im = (await shown(api, url)).convert("RGBA")
    assert (im.getpixel((5, 5))[3], im.getpixel((200, 150))[3]) == (0, 255)
    assert (await api.post(f"/designs/files/{f['id']}/remove-background", headers=boss)).json()["url"] == url
    # the result is not among the files of the person
    assert len((await api.get("/designs/files", headers=boss)).json()) == 1
    # one colour to the edges: nothing would stay
    plain = await upload(api, boss, data=picture(back=0, mode="L"))
    r = await api.post(f"/designs/files/{plain['id']}/remove-background", headers=boss)
    assert (r.status_code, r.json()["detail"]) == (422, "Не вдалося відокремити фон")


def test_background_goes_around_corners():
    """A spiral of the background, 8 megapixels, stays quick."""
    data = np.full((2400, 3400, 3), 255, np.uint8)
    for i in range(1, 12):
        data[i * 200 - 40 : i * 200, (0 if i % 2 else 200) : (3200 if i % 2 else 3400)] = 0
    began = time.monotonic()
    alpha = np.asarray(pictures.cut_background(Image.fromarray(data)))[..., 3]
    assert not alpha[data[..., 0] == 255].any() and alpha[data[..., 0] == 0].all()
    assert time.monotonic() - began < 30


@pytest.fixture
def program(monkeypatch):
    """A program at http://pics.test; `asked` — its jobs, `answer` — what it says."""
    state = {"asked": [], "answer": lambda: httpx.Response(200, content=picture(back=(0, 0, 255)), headers={"content-type": "image/png"})}

    def reply(r: httpx.Request) -> httpx.Response:
        if r.url.path == "/manifest":
            return httpx.Response(200, json={"name": "Тінь", "version": "2", "place": "image", "params": [{"key": "size", "label": "Розмір", "type": "number", "unit": "мм", "min": 1, "max": 9, "default": 3}]})
        body = r.read()
        state["asked"].append((r.url.path, r.headers.get("authorization"), json.loads(body.split(b'name="job"')[1].split(b"\r\n")[2])))
        return state["answer"]()

    monkeypatch.setattr(connections, "client", lambda *_: httpx.AsyncClient(transport=httpx.MockTransport(reply)))
    return state


async def test_a_connected_program(api, boss, program):
    p = (await api.post("/modules/programs", json={"url": "http://pics.test", "key": "secret-key"}, headers=boss)).json()
    effects = (await api.get("/designs/settings", headers=boss)).json()["effects"]
    assert [e["id"] for e in effects] == ["halftone", "background", p["id"]]
    f = await upload(api, boss)
    run = lambda **v: api.post(f"/modules/{p['id']}/run", json={"fileId": f["id"], "values": v}, headers=boss)  # noqa: E731
    url = (await run(size=5)).json()["url"]
    assert (await shown(api, url)).convert("RGB").getpixel((5, 5))[2] > 240
    path, key, job = program["asked"][0]
    assert (path, key, job["place"], job["values"], job["context"]["pxW"]) == ("/process", "Bearer secret-key", "image", {"size": 5}, 400)
    # the same work is not done twice
    assert (await run(size=5)).json()["url"] == url and len(program["asked"]) == 1
    assert (await run(size=50)).json()["detail"] == "Перевірте значення: Розмір"

    said = lambda r: (r.status_code, r.json()["detail"])  # noqa: E731
    program["answer"] = lambda: httpx.Response(422, json={"detail": "Замалий файл"})
    assert said(await run(size=6)) == (422, "Замалий файл")
    program["answer"] = lambda: httpx.Response(200, content=b"<html>", headers={"content-type": "text/html"})
    assert said(await run(size=6)) == (422, "«Тінь» не може обробити цей файл")
    program["answer"] = lambda: httpx.Response(200, content=b"no", headers={"content-type": "image/png"})
    assert said(await run(size=6)) == (422, "«Тінь» не може обробити цей файл")
    program["answer"] = lambda: httpx.Response(500)
    assert said(await run(size=6)) == (503, "«Тінь» відповідає помилкою 500")
    state = next(m for m in (await api.get("/modules", headers=boss)).json() if m["id"] == p["id"])["state"]
    assert state == "silent"
    await api.put(f"/modules/{p['id']}", json={"enabled": False}, headers=boss)
    assert said(await run(size=6)) == (404, "Модуль не підключено")


async def test_settings_and_fonts(api, boss):
    s = (await api.get("/designs/settings", headers=boss)).json()
    assert (s["defaultFontId"], s["halftone"]["stepMm"], s["halftone"]["color"], s["halftone"]["maxStepMm"]) == ("inter", 3, None, 20)
    await api.put("/modules/programs/halftone", json={"values": {"colors": "single", "stepMm": 4}}, headers=boss)
    f = await send(api, boss, "/designs/fonts", "x.ttf", font("Aa" + pictures.UKRAINIAN))
    f = f.json()
    assert (f["name"], f["weight"], f["styles"], f["ukrainian"], f["enabled"]) == ("Тестова Гарнітура", 700, "Жирний", True, True)
    assert (await send(api, boss, "/designs/fonts", "x.ttf", font("Aa"))).json()["enabled"] is False
    r = await send(api, boss, "/designs/fonts", "x.ttf", b"nothing")
    assert (r.status_code, r.json()["detail"]) == (422, "Не вдалося прочитати шрифт. Потрібен файл TTF, OTF, WOFF або WOFF2.")

    put = lambda **x: api.put("/designs/settings", json={**s, **x}, headers=boss)  # noqa: E731
    r = (await put(fonts=[*s["fonts"], f], minDpi=250)).json()
    assert (r["fonts"][-1]["url"], r["minDpi"], r["halftone"]["stepMm"], r["halftone"]["color"]) == (f["url"], 250, 4, "#1f4e46")
    text = {"id": "t", "type": "text", "fontId": f["id"], "text": "Ї"}
    design = f"/designs/{uuid.uuid4()}"
    assert (await api.put(design, json={"sides": {"front": [text]}}, headers=boss)).status_code == 200
    r = await put()
    assert (r.status_code, r.json()["detail"]) == (409, "Шрифт «Тестова Гарнітура» є в збереженому дизайні. Його можна лише вимкнути.")
    assert (await put(defaultFontId="no")).json()["detail"] == "Типовий шрифт має бути ввімкнений"
    assert (await put(fonts=[*s["fonts"], {**f, "id": "other", "url": f"/api/v1/files/{uuid.uuid4()}"}])).status_code == 422
    assert (await put(fonts=[*s["fonts"], {**f, "url": "https://evil.test/a.ttf"}])).status_code == 422
    _, worker = await staff_of(api, boss, "manager")
    assert (await api.get("/designs/settings", headers=worker)).status_code == 200
    assert (await api.put("/designs/settings", json=s, headers=worker)).status_code == 403


async def test_a_design_stays_as_it_was_sold(api, boss, shop):  # noqa: F811
    f = await upload(api, boss)
    image = {"id": "i", "type": "image", "fileId": f["id"], "url": f["url"], "x": 0, "y": 10, "w": 50, "h": 40}
    i = str(uuid.uuid4())
    d = (await api.put(f"/designs/{i}", json={"sides": {"front": [image]}, "edges": {"mode": "mirror"}}, headers=boss)).json()
    assert (d["id"], d["sides"], d["edges"]) == (i, {"front": [image]}, {"mode": "mirror"})
    assert (await api.get(f"/designs/{i}", headers=boss)).json() == d
    for wrong in ({"back": [{**image, "url": "https://evil.test/x.png"}]}, {"hat": []}, {"front": [{"id": "x", "type": "script"}]}):
        assert (await api.put(f"/designs/{i}", json={"sides": wrong}, headers=boss)).status_code == 422
    _, manager = await staff_of(api, boss, "manager")
    assert (await api.put(f"/designs/{i}", json={"sides": {}}, headers=manager)).status_code == 409
    two_sided = f"/designs/{uuid.uuid4()}"
    assert (await api.put(two_sided, json={"sides": {"sheetFront": [{**image, "cut": {"shape": "circle", "radius": 3}}], "sheetBack": []}}, headers=boss)).status_code == 200
    assert (await api.get(f"/designs/{uuid.uuid4()}", headers=boss)).json()["detail"] == "Дизайн не знайдено"

    sold = line()
    sold["config"]["values"]["design"] = {"id": i, "previews": {}, "layouts": []}
    # the second one is of the time when the server kept no designs
    lost = line()
    lost["config"]["values"]["design"] = {"id": str(uuid.uuid4()), "previews": {}, "layouts": []}
    await shop.order(items=[sold, lost])
    r = await api.put(f"/designs/{i}", json={"sides": {}}, headers=boss)
    assert (r.status_code, r.json()["detail"]) == (409, "Дизайн уже в замовленні. Відкрийте його ще раз, щоб зробити новий.")
    assert (await api.get(f"/designs/{i}", headers=boss)).json() == d


# ---------------------------------------------------------------- «Лекала»

@pytest.fixture
async def shirts(api, boss) -> str:
    """A group of T-shirts."""
    from src.dependencies import get_db
    from src.main import app
    from src.models.nomenclature import NomGroups, NomNodes

    async for db in app.dependency_overrides[get_db]():
        g = uuid.uuid4()
        db.add(NomNodes(id=g, kind="group", name="Футболки"))
        await db.flush()
        db.add(NomGroups(id=g, tier_versions=[], finishing={}, attributes=["Модель", "Стать", "Колір", "Розмір"], swatches={"Колір": {"Білий": ["#ffffff"]}}))
        await db.commit()
    return str(g)


def size(name="M", **x) -> dict:
    return {"size": name, "width": 520, "length": 720, "shoulder": 450, "neckWidth": 180, "neckDepth": 100, "sleeveLength": 210, "sleeveWidth": 190, **x}


async def test_templates(api, boss, shirts):
    body = {"name": "Класична", "groupId": shirts, "attributes": {"Модель": "Класична", "Стать": "Чоловіча"}, "neck": "round", "fit": "straight", "sizes": [size("S"), size()]}
    ask = lambda m, p="", **x: api.request(m, f"/garment-templates{p}", json={**body, **x}, headers=boss)  # noqa: E731
    t = (await ask("POST")).json()
    assert {k: t[k] for k in body} == body and t["updatedBy"] and t["updatedAt"]
    assert (await api.get("/garment-templates", headers=boss)).json() == [t]
    other = {"name": "Друга", "attributes": {"Модель": "Друга", "Стать": "Чоловіча"}}
    for x, code, text in (
        ({"name": "КЛАСИЧНА"}, 409, "Лекало з такою назвою вже є"),
        ({"name": "Інша"}, 409, "Для цієї моделі вже є «Класична»"),
        ({**other, "attributes": {"Модель": "Друга"}}, 422, "Заповніть поле «Стать»"),
        ({**other, "sizes": [size(width=1200)]}, 422, "M, виріб, ширина: від 200 до 1000 мм"),
        ({**other, "sizes": [size(waist=530)]}, 422, "M: талія ширша за виріб"),
        ({**other, "sizes": []}, 422, "Додайте хоча б один розмір"),
        ({**other, "groupId": str(uuid.uuid4())}, 422, "Групу номенклатури не знайдено"),
    ):
        r = await ask("POST", **x)
        assert (r.status_code, r.json()["detail"]) == (code, text)

    photo = (await send(api, boss, "/garment-templates/photos", "shirt.webp", picture("WEBP"), "image/webp")).json()["url"]
    marks = {k: [200 if k == "ob" else 10, 20] for k in Mark.__args__}
    front = {"url": photo, "name": "shirt.jpg", "pxW": 400, "pxH": 300, "size": "M", "marks": marks, "placed": {}}
    r = (await ask("PUT", f"/{t['id']}", photos={"front": front}, points={"back": {"N": [10, 20]}})).json()
    assert (r["photos"], r["points"]) == ({"front": front}, {"back": {"N": [10, 20]}})
    assert (await ask("PUT", f"/{t['id']}", photos={"front": {**front, "url": "data:image/webp;base64,AA"}})).status_code == 422
    assert (await ask("PUT", f"/{uuid.uuid4()}")).status_code == 404

    # an import is saved as a whole
    bring = lambda *items: api.post("/garment-templates/import", json={"items": list(items)}, headers=boss)  # noqa: E731
    twice = {"template": {**body, **other}}
    assert (await bring(twice, twice)).status_code == 409
    assert len((await api.get("/garment-templates", headers=boss)).json()) == 1
    r = await bring({"id": t["id"], "template": {**body, "neck": "v"}}, twice)
    assert [(x["name"], x["neck"]) for x in r.json()] == [("Класична", "v"), ("Друга", "round")]

    _, manager = await staff_of(api, boss, "manager")
    assert len((await api.get("/garment-templates", headers=manager)).json()) == 2
    assert (await api.delete(f"/garment-templates/{t['id']}", headers=manager)).status_code == 403
    assert (await api.delete(f"/garment-templates/{t['id']}", headers=boss)).status_code == 204
    assert (await api.delete(f"/garment-templates/{t['id']}", headers=boss)).status_code == 404
