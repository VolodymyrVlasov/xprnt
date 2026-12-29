"""POST /calculate. The answer is CalculateResponse of admin-v2 features/constructor/types.ts without
`minutes` and `work`: the time of the workshop is counted from `rows` (op, qty) by the planning."""
from typing import Any, Literal, Optional, Union

from pydantic import BaseModel

from app.products.models import CalcValues, Model, Product, Sources

Number = Union[int, float]


class CalculateRequest(Model):
    product: Product
    values: CalcValues = CalcValues()
    #: groups, items with their 11 tier prices, machines with their options
    sources: Sources
    #: site: no rows of the price and no result fields
    audience: Literal["admin", "site"] = "site"


class ValueIssue(BaseModel):
    field: str
    part: Optional[str] = None
    message: str


class SheetPlan(BaseModel):
    title: Optional[str]
    sheetW: Number
    sheetH: Number
    cols: int
    rows: int
    itemW: Number
    itemH: Number
    bleed: Number
    gap: Number
    shape: Literal["rect", "round", "rounded"]
    radius: Number
    grid: bool
    backing: Number
    fold: Optional[Literal["v", "h"]]
    perSheet: Number
    sheets: Number


class RollRow(BaseModel):
    count: int
    perRow: int
    w: Number
    h: Number


class RollPlan(BaseModel):
    rollW: Number
    wrap: Number
    rows: list[RollRow]
    items: Number
    meters: Number


class ResultRow(BaseModel):
    field: str
    label: Optional[str]
    qty: Optional[Number]
    value: Any
    unit: Optional[str]
    tier: Optional[int]
    price: Optional[Number]
    cost: Optional[Number]
    priced: bool
    op: Optional[str] = None
    itemId: Optional[int] = None


class CalculateResponse(BaseModel):
    #: None while the values give no price, see `issues`
    total: Optional[Number]
    perItem: Optional[Number]
    #: pieces of one set the customer gets: kiss-cut is rounded up to whole sheets
    quantity: Optional[Number]
    issues: list[ValueIssue]
    sheets: list[SheetPlan]
    roll: Optional[RollPlan]
    rows: list[ResultRow]
    result: Optional[dict[str, Any]]
