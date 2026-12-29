from typing import Any, Optional

from fastapi import APIRouter

from app.products import check
from app.products.plan import respond
from app.products.sources import SourceIndex
from app.schemas.calculator import (
    CalculateRequest,
    CalculateResponse,
    FromPricesRequest,
    Number,
    PreviewRequest,
    PreviewResponse,
    ValidateRequest,
    ValidateResponse,
)

router = APIRouter(prefix="/calculate", tags=["calculator"])


# not async: a calculation is pure CPU work and must not hold the event loop
@router.post("", response_model=CalculateResponse, response_model_exclude_unset=True)
def calculate(request: CalculateRequest) -> dict[str, Any]:
    return respond(request.product, request.values, request.sources, request.audience)


@router.post("/preview", response_model=PreviewResponse, response_model_exclude_unset=True)
def preview(request: PreviewRequest) -> dict[str, Any]:
    return check.preview(request.product, request.values, request.sources)


@router.post("/validate", response_model=ValidateResponse, response_model_exclude_unset=True)
def validate(request: ValidateRequest) -> dict[str, Any]:
    return check.validate(request.product, request.sources)


@router.post("/from-prices", response_model=dict[str, Optional[Number]])
def from_prices(request: FromPricesRequest) -> dict[str, Any]:
    """«від … ₴/шт» of a list of products"""
    ix = SourceIndex(request.sources)
    return {id: check.from_price(p, ix) for id, p in request.products.items()}
