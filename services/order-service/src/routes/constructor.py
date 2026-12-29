"""«Конструктор виробів» (the admin) and the calculators made of its products (everybody who sells or makes them)."""
import copy
import uuid
from datetime import date, datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_current_user, get_db, require_role
from src.models.constructor import ConstructorEvents, ConstructorProducts
from src.models.equipment import StoredFiles
from src.models.user import Users
from src.schemas.constructor import (
    CalculateInput,
    Draft,
    PreviewInput,
    ProductDetail,
    ProductEvent,
    ProductInput,
    ProductRow,
    ProductsPage,
    SaveResult,
    StatusInput,
    ValidateInput,
    Validation,
)
from src.services import calculation, calculator
from src.services import constructor as cnst
from src.services.access import aware, full_name, role_of
from src.services.files import file_url, save_file
from src.services.product_history import product_changes
from src.services.rights import has_right
from src.services.sources import build_sources
from src.services.staff import KYIV, bad, conflict, missing
from src.utils.sorting import by_name, page_of

router = APIRouter(tags=["constructor"])
admin_only = require_role("admin")
IMAGES = ("image/jpeg", "image/png", "image/webp")


async def can_calculate(user: Users = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> Users:
    """The calculator is a part of «Вироби» and of an order."""
    for right in ("products", "orders"):
        if await has_right(db, user, right):
            return user
    raise HTTPException(status.HTTP_403_FORBIDDEN, "Немає доступу до розділу")


def is_admin(user: Users) -> bool:
    return role_of(user) == "admin"


# ---------------------------------------------------------------- what a product is made of

@router.get("/product-templates")
async def templates(_: Users = Depends(admin_only)) -> list[dict[str, Any]]:
    return cnst.TEMPLATES


@router.get("/catalog/categories")
async def categories(_: Users = Depends(can_calculate)) -> list[dict[str, Any]]:
    return cnst.CATEGORIES


@router.get("/products/sources")
async def sources(db: AsyncSession = Depends(get_db), user: Users = Depends(can_calculate)) -> dict[str, Any]:
    src = await build_sources(db)
    if not await has_right(db, user, "fin:prices"):
        for x in [*src["items"], *(o for m in src["machines"] for o in m["options"])]:
            x["prices"] = [0] * len(x["prices"])
    return src


@router.post("/products/files", status_code=status.HTTP_201_CREATED)
async def upload(file: UploadFile, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    if file.content_type not in IMAGES:
        raise bad("Лише JPG, PNG або WebP")
    row = await save_file(db, file, user.id, 5)
    return {"id": str(row.id), "url": file_url(row.id)}


# ---------------------------------------------------------------- the journal

def _detail(p: ConstructorProducts) -> ProductDetail:
    return ProductDetail(**cnst.as_json(p), updatedAt=p.updated_at, updatedBy=p.updated_by, imageUrl=file_url(p.image_id))


def _row(p: ConstructorProducts, from_price: Optional[float] = None) -> ProductRow:
    keys = ("id", "name", "template_key", "category_id", "status", "icon", "updated_at", "updated_by")
    values = {k: getattr(p, k) for k in keys}
    return ProductRow(**values, image_url=file_url(p.image_id), params_count=len(p.params), from_price=from_price)


class Filters:
    def __init__(
        self,
        q: str = "",
        template: str = "",
        category: str = "",
        status: str = "",
        calculator: str = "",
        from_: Optional[date] = Query(None, alias="from"),
        to: Optional[date] = None,
    ):
        self.q = q.strip().lower()
        self.templates, self.categories, self.statuses = ({x for x in v.split(",") if x} for v in (template, category, status))
        self.calculator, self.from_, self.to = calculator, from_, to

    def ok(self, p: ConstructorProducts, any_status: bool = False) -> bool:
        day = aware(p.updated_at).astimezone(KYIV).date()
        return (
            self.q in p.name.lower()
            and (not self.templates or p.template_key in self.templates)
            and (not self.categories or p.category_id in self.categories)
            and (any_status or not self.statuses or p.status in self.statuses)
            and (self.calculator not in ("on", "off") or (p.status == "enabled") == (self.calculator == "on"))
            and (not self.from_ or day >= self.from_)
            and (not self.to or day <= self.to)
        )


@router.get("/products", response_model=ProductsPage)
async def list_products(
    f: Filters = Depends(),
    sort: str = "updated",
    cursor: str = Query("0", max_length=9),
    limit: int = Query(50, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    user: Users = Depends(can_calculate),
):
    rows = [p for p in await cnst.load_products(db) if f.ok(p) and (is_admin(user) or p.status == "enabled")]
    rows.sort(key=lambda p: by_name(p.name))
    if sort != "name":
        rows.sort(key=lambda p: p.updated_at, reverse=True)
    page, after = page_of(rows, cursor, limit)
    prices: dict[str, Optional[float]] = {}
    if page and f.calculator == "on" and await has_right(db, user, "fin:prices"):
        try:
            prices = await calculator.from_prices({str(p.id): cnst.calculable(p) for p in page}, await build_sources(db))
        except HTTPException:
            # the list is useful without «від … ₴/шт»
            pass
    return ProductsPage(total=len(rows), items=[_row(p, prices.get(str(p.id))) for p in page], next_cursor=after)


@router.get("/products/facets")
async def facets(f: Filters = Depends(), db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    every = await cnst.load_products(db)
    found = [p.status for p in every if f.ok(p, any_status=True)]
    return {"status": {s: found.count(s) for s in ("draft", "enabled", "disabled")}, "total": len(every)}


# ---------------------------------------------------------------- a product

async def _product(db: AsyncSession, id_: uuid.UUID, lock: bool = False) -> ConstructorProducts:
    p = await cnst.product_of(db, id_, lock)
    if not p:
        raise missing(calculation.NOT_FOUND)
    return p


async def _fill(db: AsyncSession, p: ConstructorProducts, b: ProductInput, user: Users) -> None:
    if not b.name:
        raise bad("Вкажіть назву")
    if not cnst.category_name(b.category_id):
        raise bad("Виберіть категорію")
    if not b.template_key:
        raise bad("Виберіть шаблон")
    if b.image_id and b.image_id != p.image_id and not await db.get(StoredFiles, b.image_id):
        raise bad("Фото не знайдено, завантажте ще раз")
    p.name, p.name_key, p.category_id = b.name, b.name.lower(), b.category_id
    # the template of a saved product never changes
    p.template_key = p.template_key or b.template_key
    p.description, p.image_id, p.icon = b.description, b.image_id, b.icon
    p.params = [x.model_dump(by_alias=True) for x in b.params]
    p.calculation = b.calculation.model_dump(by_alias=True)
    p.tech, p.view = b.tech, b.view
    p.updated_by = cnst.short_author(user)


async def _flush(db: AsyncSession) -> None:
    """The names are unique in the database, so two people cannot take one at the same time."""
    try:
        await db.flush()
    except IntegrityError:
        raise conflict("Виріб з такою назвою вже є в цій категорії")


@router.post("/products", response_model=SaveResult, status_code=status.HTTP_201_CREATED)
async def create(body: ProductInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    """Always a draft: it is switched on after the first save."""
    p = ConstructorProducts(id=uuid.uuid4(), status="draft")
    await _fill(db, p, body, user)
    db.add(p)
    await _flush(db)
    cnst.log_created(db, p, user)
    await db.commit()
    return SaveResult(product=_detail(p), validation=None)


@router.get("/products/{id_}", response_model=ProductDetail)
async def get_product(id_: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(can_calculate)):
    p = await _product(db, id_)
    if p.status != "enabled" and not is_admin(user):
        raise missing(calculation.NOT_FOUND)
    return _detail(p)


@router.get("/products/{id_}/history", response_model=list[ProductEvent])
async def history(id_: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    """The newest first."""
    await _product(db, id_)
    q = select(ConstructorEvents).where(ConstructorEvents.product_id == id_).order_by(ConstructorEvents.id.desc())
    return [ProductEvent(id=str(e.id), at=e.at, author=e.author, text=e.text, changes=e.changes) for e in (await db.execute(q)).scalars()]


@router.put("/products/{id_}", response_model=SaveResult)
async def save(id_: uuid.UUID, body: ProductInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    """Switching on goes through the check: with errors the changes are saved, but the calculator is off."""
    p = await _product(db, id_, lock=True)
    was = copy.deepcopy(cnst.as_json(p))
    await _fill(db, p, body, user)
    await _flush(db)
    p.status = body.status
    src = await build_sources(db)
    validation = None
    if p.status == "enabled":
        validation = Validation(**await calculator.validate(cnst.as_json(p), src))
        if validation.errors:
            p.status = "disabled" if was["status"] == "enabled" else was["status"]
    changes = product_changes(was, cnst.as_json(p), src, cnst.category_name)
    if changes:
        failed = body.status == "enabled" and p.status != "enabled"
        cnst.log(db, p, full_name(user), "Змінено виріб, калькулятор вимкнено через помилки" if failed else "Змінено виріб", changes)
    p.updated_at = datetime.now(tz=KYIV)
    await db.commit()
    return SaveResult(product=_detail(p), validation=validation)


@router.post("/products/{id_}/duplicate", response_model=ProductDetail, status_code=status.HTTP_201_CREATED)
async def duplicate(id_: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    src = await _product(db, id_)
    taken = {p.name_key for p in await cnst.load_products(db) if p.category_id == src.category_id}
    name, k = f"{src.name} (копія)", 1
    while name.lower() in taken:
        k += 1
        name = f"{src.name} (копія {k})"
    own = {"id", "name", "name_key", "status", "updated_by", "created_at", "updated_at"}
    values = {a.key: copy.deepcopy(getattr(src, a.key)) for a in ConstructorProducts.__mapper__.column_attrs if a.key not in own}
    p = ConstructorProducts(**values, id=uuid.uuid4(), name=name, name_key=name.lower(), status="draft", updated_by=cnst.short_author(user))
    db.add(p)
    await _flush(db)
    cnst.log_created(db, p, user, copy_of=src.name)
    await db.commit()
    return _detail(p)


@router.put("/products/{id_}/status", response_model=ProductDetail)
async def set_status(id_: uuid.UUID, body: StatusInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin_only)):
    p = await _product(db, id_, lock=True)
    if body.status == "enabled":
        found = await calculator.validate(cnst.as_json(p), await build_sources(db))
        n = len(found["errors"])
        if n:
            word = "помилка" if n == 1 else "помилки" if n < 5 else "помилок"
            return JSONResponse({"detail": f"Виріб не можна ввімкнути — {n} {word}", **found}, 422)
    was = p.status
    if was != body.status:
        p.status, p.updated_by = body.status, cnst.short_author(user)
        cnst.log_status(db, p, user, was)
        await db.commit()
    return _detail(p)


# ---------------------------------------------------------------- calculation; an unsaved product comes as «new»

async def _stored(db: AsyncSession, id_: str) -> ConstructorProducts:
    try:
        return await _product(db, uuid.UUID(id_))
    except ValueError:
        raise missing(calculation.NOT_FOUND)


def _draft(d: Draft) -> dict[str, Any]:
    return d.model_dump(by_alias=True)


@router.post("/products/{id_}/validate", response_model=Validation)
async def validate(id_: str, body: ValidateInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    product = _draft(body.product) if body.product else cnst.as_json(await _stored(db, id_))
    return await calculator.validate(product, await build_sources(db))


@router.post("/products/{id_}/calculate")
async def calculate(id_: str, body: CalculateInput, db: AsyncSession = Depends(get_db), user: Users = Depends(can_calculate)):
    if body.product:
        if not is_admin(user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Конструктор виробів доступний лише адміністратору")
        product = _draft(body.product)
    else:
        p = await _stored(db, id_)
        if p.status != "enabled" and not is_admin(user):
            raise missing(calculation.NOT_FOUND)
        product = cnst.calculable(p)
    r = await calculation.answer(db, product, body.values, body.audience)
    return r if await has_right(db, user, "fin:prices") else calculation.without_prices(r)


@router.post("/products/{id_}/calculation/preview")
async def preview(id_: str, body: PreviewInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    """The code on the test values."""
    return await calculator.preview(_draft(body.product), body.values, await build_sources(db))
