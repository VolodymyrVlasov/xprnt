"""ТТН of Nova Poshta, its settings and directories."""
import uuid

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.order import Orders
from src.models.user import Users
from src.routes.orders import office
from src.schemas.module import CheckResult
from src.schemas.shipment import ConnectionInput, Defaults, DeliverySettings, NumberInput, Quote, QuoteInput, ShipmentInput, ShipmentView
from src.services import delivery, novaposhta, shipments
from src.services.access import STAFF_ROLES
from src.services.order_base import find_order

router = APIRouter(tags=["shipments"])
staff = [Depends(require_role(*STAFF_ROLES))]
admin = [Depends(require_role("admin"))]


# ---------------------------------------------------------------- the ТТН of an order

@router.get("/orders/{ref}/shipment", response_model=ShipmentView)
async def get_shipment(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await shipments.view(db, user, await find_order(db, ref))


async def _view(db: AsyncSession, user: Users, o: Orders) -> ShipmentView:
    await db.refresh(o)
    return await shipments.view(db, user, o)


@router.post("/orders/{ref}/shipment", response_model=ShipmentView)
async def create_shipment(ref: str, body: ShipmentInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await _view(db, user, await shipments.create(db, user, ref, body))


@router.put("/orders/{ref}/shipment", response_model=ShipmentView)
async def change_shipment(ref: str, body: ShipmentInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await _view(db, user, await shipments.update(db, user, ref, body))


@router.delete("/orders/{ref}/shipment", response_model=ShipmentView)
async def delete_shipment(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await _view(db, user, await shipments.remove(db, user, ref))


@router.put("/orders/{ref}/shipment/number", response_model=ShipmentView)
async def put_number(ref: str, body: NumberInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await _view(db, user, await shipments.set_number(db, user, ref, body.ttn))


@router.post("/shipments/quote", response_model=Quote)
async def get_quote(body: QuoteInput, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await shipments.quote(db, body)


@router.get("/shipments/marking")
async def get_marking(
    orders: str = Query(max_length=10_000), copies: int = Query(1, ge=1, le=9), db: AsyncSession = Depends(get_db), _: Users = Depends(office)
):
    pdf = await shipments.marking(db, [r for r in orders.split(",") if r], copies)
    return Response(pdf, media_type="application/pdf", headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------- settings

@router.get("/delivery-settings", response_model=DeliverySettings, dependencies=admin)
async def get_settings(db: AsyncSession = Depends(get_db)):
    return await delivery.settings_view(db)


@router.put("/delivery-settings", response_model=DeliverySettings, dependencies=admin)
async def put_settings(body: Defaults, db: AsyncSession = Depends(get_db)):
    await delivery.save_defaults(db, body)
    return await delivery.settings_view(db)


@router.post("/delivery-settings/{company_id}/check", response_model=CheckResult, dependencies=admin)
async def check_connection(company_id: uuid.UUID, body: ConnectionInput, db: AsyncSession = Depends(get_db)):
    return await delivery.check(db, company_id, body)


@router.put("/delivery-settings/{company_id}", response_model=DeliverySettings, dependencies=admin)
async def put_connection(company_id: uuid.UUID, body: ConnectionInput, db: AsyncSession = Depends(get_db)):
    await delivery.connect(db, company_id, body)
    return await delivery.settings_view(db)


@router.delete("/delivery-settings/{company_id}", response_model=DeliverySettings, dependencies=admin)
async def delete_connection(company_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    await delivery.disconnect(db, company_id)
    return await delivery.settings_view(db)


# ---------------------------------------------------------------- directories: the names are the values of the forms

def _rows(names: list[str]) -> list[dict[str, str]]:
    return [{"id": n, "name": n} for n in dict.fromkeys(names)]


@router.get("/references/np-cities", dependencies=staff)
async def np_cities(q: str = Query("", max_length=100), text: str = Query("", max_length=3000)):
    """`q` — a search, `text` — the towns a pasted text speaks about."""
    found = await (novaposhta.cities_in(text) if text else novaposhta.cities(q))
    return _rows([c.label for c in found])


@router.get("/references/np-warehouses", dependencies=staff)
async def np_points(city: str = Query("", max_length=300), kind: str = "", q: str = Query("", max_length=100)):
    found = await novaposhta.find_city(city) if city else None
    if not found:
        return []
    kinds = [kind] if kind in ("branch", "locker") else ["branch", "locker"]
    return _rows([p.label for k in kinds for p in await novaposhta.points(found, k, q)])


@router.get("/references/np-streets", dependencies=staff)
async def np_streets(city: str = Query("", max_length=300), q: str = Query("", max_length=100)):
    found = await novaposhta.find_city(city) if city else None
    return _rows([s.label for s in await novaposhta.streets(found, q)]) if found else []
