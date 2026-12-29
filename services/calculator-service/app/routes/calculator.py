from typing import Any

from fastapi import APIRouter

from app.products.plan import respond
from app.schemas.calculator import CalculateRequest, CalculateResponse

router = APIRouter(prefix="/calculate", tags=["calculator"])


# not async: a calculation is pure CPU work and must not hold the event loop
@router.post("", response_model=CalculateResponse, response_model_exclude_unset=True)
def calculate(request: CalculateRequest) -> dict[str, Any]:
    return respond(request.product, request.values, request.sources, request.audience)
