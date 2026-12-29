"""Asks calculator-service: it keeps nothing, so the product, the nomenclature and the equipment go with every request."""
from typing import Any, Optional

import httpx
from fastapi import HTTPException, status

from src.config import settings
from src.services.staff import bad

Json = dict[str, Any]

#: the tests put the application of calculator-service here
transport: Optional[httpx.AsyncBaseTransport] = None


async def _ask(path: str, body: Json) -> Any:
    try:
        async with httpx.AsyncClient(base_url=settings.CALCULATOR_SERVICE_URL, transport=transport, timeout=20) as client:
            r = await client.post(f"/calculate{path}", json=body)
    except httpx.HTTPError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Калькулятор не відповідає, спробуйте ще раз")
    if r.status_code == 422:
        # not a mistake of a person: the editor always sends whole values
        where = ".".join(str(x) for x in r.json()["detail"][0]["loc"][1:])
        raise bad(f"Калькулятор не прийняв дані: {where}")
    if r.status_code != 200:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Калькулятор не зміг порахувати, спробуйте ще раз")
    return r.json()


async def calculate(product: Json, values: Json, sources: Json, audience: str) -> Json:
    return await _ask("", {"product": product, "values": values, "sources": sources, "audience": audience})


async def preview(product: Json, values: Json, sources: Json) -> Json:
    return await _ask("/preview", {"product": product, "values": values, "sources": sources})


async def validate(product: Json, sources: Json) -> Json:
    return await _ask("/validate", {"product": product, "sources": sources})


async def from_prices(products: dict[str, Json], sources: Json) -> dict[str, Optional[float]]:
    return await _ask("/from-prices", {"products": products, "sources": sources}) if products else {}
