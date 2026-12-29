"""Contract of «Конструктор виробів» and of the calculators of admin-v2 (features/constructor/types.ts)."""
import json
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal, Optional

from pydantic import Field, StringConstraints, model_validator

from src.schemas.staff import Camel, Text

Status = Literal["draft", "enabled", "disabled"]
TemplateKey = Literal["sheet", "booklet", "sticker", "wide", "tshirt", "cup", "canvas"]
ParamType = Literal[
    "size", "material", "print", "cut", "coating", "post", "custom", "quantity", "sets",
    "cover", "block", "insert", "binding", "shirt", "places", "stretch", "fixing", "cup",
]
Audience = Literal["admin", "site"]
Json = dict[str, Any]

MAX_BYTES = 2_000_000


def plain_json(x: Any) -> None:
    """The parts of a product are kept as they came, so here is only what the database could not keep."""
    try:
        size = len(json.dumps(x, allow_nan=False, ensure_ascii=False))
    except (ValueError, RecursionError):
        raise ValueError("Not a JSON")
    if size > MAX_BYTES:
        raise ValueError("Too long")


class Param(Camel):
    """The type is known, the rest is checked by calculator-service."""

    model_config = {**Camel.model_config, "extra": "allow"}
    type: ParamType


class Extra(Camel):
    name: str = Field(max_length=100)
    item_id: Optional[int] = None


class Example(Camel):
    id: str = Field(max_length=64)
    label: str = Field(max_length=500)
    values: Json
    expected: Optional[float] = None
    prices: dict[str, float] = {}


class Calculation(Camel):
    code: str = Field(max_length=100_000)
    is_default: bool = False
    extras: list[Extra] = Field(default=[], max_length=50)
    examples: list[Example] = Field(default=[], max_length=50)


class ProductInput(Camel):
    name: Text
    category_id: Optional[str] = None
    template_key: Optional[TemplateKey] = None
    description: Annotated[str, StringConstraints(max_length=1000)] = ""
    status: Status = "draft"
    image_id: Optional[uuid.UUID] = None
    icon: Optional[str] = Field(default=None, max_length=64)
    params: list[Param]
    calculation: Calculation
    tech: Json
    view: Json

    @model_validator(mode="after")
    def _parts(self) -> "ProductInput":
        types = [p.type for p in self.params]
        if len(set(types)) != len(types):
            raise ValueError("Every parameter may be in a product once")
        plain_json(self.model_dump(mode="json"))
        return self


class ProductDetail(ProductInput):
    id: uuid.UUID
    updated_at: datetime
    updated_by: str
    image_url: Optional[str]


class ProductRow(Camel):
    id: uuid.UUID
    name: str
    template_key: str
    category_id: str
    status: Status
    icon: Optional[str]
    image_url: Optional[str]
    params_count: int
    # «від … ₴/шт», only with ?calculator=on
    from_price: Optional[float] = None
    updated_at: datetime
    updated_by: str


class ProductsPage(Camel):
    items: list[ProductRow]
    next_cursor: Optional[str] = Field(alias="next_cursor")
    total: int


class Validation(Camel):
    errors: list[Json]
    warnings: list[Json]


class SaveResult(Camel):
    product: ProductDetail
    # with errors the changes are saved, but the product is not switched on
    validation: Optional[Validation]


class StatusInput(Camel):
    status: Status


class ProductEvent(Camel):
    id: str
    at: datetime
    author: str
    text: str
    changes: list[Json]


class Draft(Camel):
    """An unsaved product of the constructor; calculator-service checks it."""

    params: list[Json]
    template_key: Optional[TemplateKey] = None
    calculation: Json
    tech: Json
    name: str = ""
    category_id: Optional[str] = None


class CalculateInput(Camel):
    values: Json = {}
    audience: Audience = "admin"
    product: Optional[Draft] = None


class PreviewInput(Camel):
    product: Draft
    values: Json = {}


class ValidateInput(Camel):
    product: Optional[Draft] = None


class LineMaterial(Camel):
    name: str
    # «12,5 м²»
    qty: str


class LineConsumption(Camel):
    item_id: int
    qty: float


class WorkStep(Camel):
    # eq:<machine>/<option> or nom:<group>
    op: str
    qty: float


class LineWork(Camel):
    steps: list[WorkStep]
    dry_hours: float


class CalculatedLine(Camel):
    """What an order keeps of a calculated product: a snapshot, later changes of the product never touch it."""

    product_id: uuid.UUID
    product_name: str
    template_key: str
    unit: str
    # pieces the client gets, all the sets together
    qty: float
    # ₴, the whole line before its discount
    price: float
    materials: list[LineMaterial]
    consumption: list[LineConsumption]
    # 0 until the norms of time are on the server: they are counted from `work`
    minutes: float
    work: LineWork
    # the answer of the calculator: OrderItem.config.calc
    calc: Json
