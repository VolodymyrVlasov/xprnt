"""ТТН of Nova Poshta: made from an order, changed and deleted before the dispatch, printed and followed."""
import asyncio
import io
import logging
import uuid
from datetime import timedelta
from typing import Any, Optional

from pypdf import PdfReader, PdfWriter
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.client import Contacts
from src.models.module import Modules
from src.models.order import Orders
from src.models.shipment import Shipments
from src.models.staff import OwnCompanies
from src.models.user import Users
from src.schemas.shipment import Draft, Quote, QuoteInput, Shipment, ShipmentInput, ShipmentView, Track
from src.services import delivery, modules, novaposhta as np
from src.services.access import aware, utcnow
from src.services.clients import phone_of
from src.services.order_base import find_order, log, order_to_write, sees_prices, service_comment, service_log, short_name
from src.services.order_states import QUOTES, stage
from src.services.orders import PARCEL, carried
from src.services.staff import bad, conflict, missing, today
from src.utils.phone import normalize_phone, validate_phone

logger = logging.getLogger(__name__)

SERVICE = "Нова Пошта"
# StatusCode of getStatusDocuments; 2 — deleted, 3 — not found (a new number is not there at once)
CODES = {
    1: "created", 12: "created", 4: "transit", 41: "transit", 5: "transit", 6: "transit", 104: "transit", 7: "arrived",
    8: "arrived", 105: "arrived", 101: "courier", 111: "courier", 112: "courier", 9: "received", 10: "received",
    11: "received", 106: "received", 102: "refused", 103: "refused",
}
FINAL = ("received", "refused")
FOLLOW_DAYS = 60
OFF = "Нову Пошту вимкнено"
NO_TTN = "ТТН немає"


# ---------------------------------------------------------------- what the window shows

async def _of(db: AsyncSession, order_id: uuid.UUID) -> Optional[Shipments]:
    return (await db.execute(select(Shipments).where(Shipments.order_id == order_id))).scalar_one_or_none()


async def _switched_off(db: AsyncSession) -> bool:
    row = await db.get(Modules, delivery.MODULE)
    return bool(row and not row.enabled)


async def _sender(db: AsyncSession) -> tuple[Optional[OwnCompanies], Optional[dict]]:
    sender_id = (await delivery.defaults(db)).sender_id
    if not sender_id:
        return None, None
    return await db.get(OwnCompanies, uuid.UUID(sender_id)), await delivery.connection(db, sender_id)


async def _blocked(db: AsyncSession, o: Orders) -> Optional[str]:
    """Why a ТТН cannot be made."""
    if o.delivery["type"] != "np":
        return "Доставка замовлення не Новою Поштою"
    if o.status == "canceled":
        return "Замовлення скасовано"
    if o.status == "returned":
        return "Замовлення повернено"
    if o.status in QUOTES:
        return "Спершу оформіть замовлення"
    if o.status in ("shipped", "successful"):
        return "Замовлення вже відправлено"
    if await _switched_off(db):
        return OFF
    company, saved = await _sender(db)
    if not saved:
        return f"Нову Пошту для {short_name(company) if company else 'відправника'} не підключено"
    return None


async def _draft(db: AsyncSession, user: Users, o: Orders, look_up: bool) -> Draft:
    """Filled from the order and the settings; a place that is not in the directory stays empty."""
    d, (_, saved) = await delivery.defaults(db), await _sender(db)
    contact = await db.get(Contacts, o.contact_id) if o.contact_id else None
    text = o.delivery.get("point") or ""
    kind = "address" if text == "адресна" else "locker" if text.lower().startswith("поштомат") else "branch"
    city = point = None
    if look_up and o.delivery.get("city"):
        try:
            city = await np.find_city(o.delivery["city"])
            point = await np.find_point(city, text) if city and kind != "address" else None
        except np.NpError as e:
            logger.warning("Nova Poshta directory: %s", e.detail)
    return Draft(
        recipient=o.contact_name, phone=(contact and phone_of(contact)) or "", kind=kind, city=city.label if city else "",
        point=point.label if point else "", seats=[{k: getattr(d, k) for k in ("weight", "length", "width", "height")}],
        declared=max(1, -int(-o.total // 1)) if await sees_prices(db, user) else 0, payer=d.payer, description=d.description,
        sender_city=saved["city"] if saved else "", sender_point=saved["point"] if saved else "", date=today(),
    )


def shipment_out(s: Shipments) -> Shipment:
    return Shipment.model_validate({
        **s.data, "ttn": s.ttn, "senderName": s.sender_name, "state": s.state, "createdAt": aware(s.created_at),
        "cost": float(s.cost), "eta": s.eta,
        "track": Track(text=s.track, at=aware(s.track_at)) if s.track and s.track_at else None,
    })


async def view(db: AsyncSession, user: Users, o: Orders) -> ShipmentView:
    s = await _of(db, o.id)
    company, saved = await _sender(db)
    blocked = None if s else await _blocked(db, o)
    return ShipmentView(
        order_number=o.number,
        sender_name=s.sender_name if s else short_name(company) if company else "—",
        sender_points=[p for p in (saved["point"], saved["locker"]) if p] if saved else [],
        shipment=shipment_out(s) if s else None,
        draft=await _draft(db, user, o, look_up=not s and not blocked),
        blocked=blocked,
        unpaid=o.payment_status != "paid" and o.total > 0,
        scope="all" if not s or s.state == "created" else "none",
    )


async def quote(db: AsyncSession, b: QuoteInput) -> Quote:
    _, saved = await _sender(db)
    if not saved:
        raise conflict("Нову Пошту не підключено")
    if not b.city or not all(s.weight or s.length * s.width * s.height for s in b.seats):
        raise bad("Вкажіть місто, вагу й габарити")
    home, city = await np.find_city(saved["city"]), await np.find_city(b.city)
    if not home or not city:
        raise bad("Міста немає в довіднику Нової Пошти")
    refs = home.delivery_ref, city.delivery_ref, b.kind
    cost, eta = await asyncio.gather(np.price(*refs, b.seats, b.declared, b.date), np.arrival(*refs, b.date))
    return Quote(cost=cost, eta=eta)


# ---------------------------------------------------------------- a request to Nova Poshta

def _fits(p: np.Point, b: ShipmentInput, sizes: tuple[float, ...]) -> None:
    """The limits are of the directory: a locker takes 20 kg, a small branch 10 or 30."""
    for s in b.seats:
        if p.max_weight and s.weight > p.max_weight:
            raise bad(f"{p.label}: місце до {p.max_weight:g} кг")
        sides = sorted((s.length, s.width, s.height), reverse=True)
        if sizes and any(a > limit for a, limit in zip(sides, sizes)):
            raise bad(f"{p.label}: місце до {' × '.join(f'{x:g}' for x in sizes)} см")
    if p.max_declared and b.declared > p.max_declared:
        raise bad(f"{p.label}: оголошена вартість до {p.max_declared:g} ₴")


def _check(b: ShipmentInput) -> None:
    if len(b.recipient.split()) < 2:
        raise bad("Вкажіть прізвище й імʼя отримувача")
    if not validate_phone(b.phone):
        raise bad("Перевірте телефон отримувача")
    if not all(x > 0 for s in b.seats for x in (s.weight, s.length, s.width, s.height)):
        raise bad("Вкажіть вагу й габарити кожного місця")
    if not b.declared or not b.description:
        raise bad("Вкажіть оголошену вартість і опис")
    if b.kind == "address" and not (b.street and b.house):
        raise bad("Вкажіть вулицю й будинок")


async def _send(db: AsyncSession, company_id: str, b: ShipmentInput, ref: str = "") -> tuple[ShipmentInput, dict]:
    """Makes a ТТН or changes the one with this ref; returns the input as it was understood and the answer."""
    _check(b)
    saved = await delivery.connection(db, company_id)
    if not saved:
        raise conflict("Компанію, від якої створено ТТН, відключено від Нової Пошти")
    key = await delivery.key_of(db, company_id)
    home, city = await np.find_city(b.sender_city or saved["city"]), await np.find_city(b.city)
    if not home or not city:
        raise bad("Міста немає в довіднику Нової Пошти")
    start = await np.find_point(home, b.sender_point)
    if not start or not start.takes_in:
        raise bad("Виберіть, звідки відправити")
    _fits(start, b, start.sends)
    point = street = None
    if b.kind == "address":
        street = await np.find_street(city, b.street)
        if not street:
            raise bad("Виберіть вулицю з довідника")
    else:
        point = await np.find_point(city, b.point) if b.point else None
        if not point or point.kind != b.kind:
            raise bad("Виберіть відділення або поштомат з довідника")
        _fits(point, b, point.receives)
    where = {"point": "", "street": street.label} if street else {"point": point.label, "street": "", "house": "", "flat": ""}
    b = b.model_copy(update={
        "phone": normalize_phone(b.phone), "city": city.label, "sender_city": home.label, "sender_point": start.label, **where,
    })
    person, contact = await np.recipient(key, b.recipient, b.phone)
    to = point.ref if point else await np.address(key, person, street, b.house, b.flat)
    properties = {
        **np.cargo(b.seats),
        "PayerType": np.PAYER[b.payer], "PaymentMethod": "Cash", "DateTime": b.date.strftime("%d.%m.%Y"),
        "ServiceType": np.SERVICE[b.kind], "Description": b.description, "Cost": str(round(b.declared)),
        "CitySender": start.city_ref, "Sender": saved["senderRef"], "SenderAddress": start.ref,
        "ContactSender": saved["contactRef"], "SendersPhone": saved["phone"].lstrip("+"),
        "CityRecipient": point.city_ref if point else city.delivery_ref, "Recipient": person, "RecipientAddress": to,
        "ContactRecipient": contact, "RecipientsPhone": b.phone.lstrip("+"),
    }
    try:
        return b, await np.save(key, properties, ref)
    except np.NpSilent:
        if ref:
            raise
        # it may have been made: a second one would be sent too
        raise np.NpError("Нова Пошта не відповіла. Перевірте в її кабінеті, чи не створено ТТН, і тоді повторіть", 502)


def short_point(b: ShipmentInput) -> str:
    """«відд. №12» of the journal of orders"""
    if b.kind == "address":
        return "адресна"
    number = b.point.split(" · ")[0].split(" ")[-1]
    return f"{'поштомат' if b.kind == 'locker' else 'відд.'} {number}"


def _put(o: Orders, s: Shipments, b: ShipmentInput, answer: dict) -> None:
    s.ttn, s.ref = str(answer["IntDocNumber"]), answer["Ref"]
    s.data = b.model_dump(mode="json", by_alias=True)
    s.cost, s.eta = float(answer.get("CostOnSite") or 0), np.day_of(answer.get("EstimatedDeliveryDate"))
    o.delivery = {"type": "np", "ttn": s.ttn, "city": b.city, "point": short_point(b)}


# ---------------------------------------------------------------- writes: the order is locked, so a second click waits

async def create(db: AsyncSession, user: Users, ref: str, b: ShipmentInput) -> Orders:
    o = await order_to_write(db, user, ref, office=True)
    if o.delivery.get("ttn"):
        raise conflict(f"ТТН {o.delivery['ttn']} вже створено")
    if blocked := await _blocked(db, o):
        raise conflict(blocked)
    if b.date < today():
        raise bad("Дата відправки вже минула")
    company, _ = await _sender(db)
    b, answer = await _send(db, str(company.id), b)
    s = Shipments(order_id=o.id, company_id=company.id, sender_name=short_name(company), state="created")
    _put(o, s, b, answer)
    db.add(s)
    log(db, o, user, "delivery", f"Створено ТТН {s.ttn}")
    await db.commit()
    return o


async def _to_change(db: AsyncSession, user: Users, ref: str) -> tuple[Orders, Shipments]:
    o = await order_to_write(db, user, ref, office=True)
    s = await _of(db, o.id)
    if not s:
        raise conflict("Цю ТТН створено в кабінеті Нової Пошти") if o.delivery.get("manual") else missing(NO_TTN)
    if await _switched_off(db):
        raise conflict(OFF)
    return o, s


async def update(db: AsyncSession, user: Users, ref: str, b: ShipmentInput) -> Orders:
    o, s = await _to_change(db, user, ref)
    if s.state != "created":
        raise conflict("Посилку вже відправлено: змініть дані в кабінеті Нової Пошти")
    b, answer = await _send(db, str(s.company_id), b, s.ref)
    _put(o, s, b, answer)
    log(db, o, user, "delivery", f"Змінено ТТН {s.ttn}")
    await db.commit()
    return o


async def remove(db: AsyncSession, user: Users, ref: str) -> Orders:
    o = await order_to_write(db, user, ref, office=True)
    if o.delivery.get("manual"):
        ttn = o.delivery["ttn"]
        if o.status in ("shipped", "successful"):
            raise conflict("Відправлену ТТН видалити не можна")
    else:
        o, s = await _to_change(db, user, ref)
        ttn = s.ttn
        if s.state != "created" or o.status in ("shipped", "successful"):
            raise conflict("Відправлену ТТН видалити не можна")
        await np.delete(await delivery.key_of(db, str(s.company_id)), s.ref)
        await db.delete(s)
    o.delivery = {k: v for k, v in o.delivery.items() if k != "manual"} | {"ttn": None}
    log(db, o, user, "delivery", f"Видалено ТТН {ttn}")
    await db.commit()
    return o


async def set_number(db: AsyncSession, user: Users, ref: str, ttn: str) -> Orders:
    """A ТТН made in the cabinet of Nova Poshta, while the module does not work here."""
    o = await order_to_write(db, user, ref, office=True)
    if await modules.is_on(db, delivery.MODULE):
        raise conflict("Нова Пошта ввімкнена: створіть ТТН у програмі")
    if o.delivery["type"] != "np":
        raise conflict("Доставка замовлення не Новою Поштою")
    if o.delivery.get("ttn") and not o.delivery.get("manual"):
        raise conflict(f"ТТН {o.delivery['ttn']} вже створено")
    if len(ttn) != 14 or not (ttn.isascii() and ttn.isdigit()):
        raise bad("Номер ТТН має 14 цифр")
    same = select(func.count()).select_from(Orders).where(Orders.id != o.id, Orders.delivery["ttn"].as_string() == ttn)
    if (await db.execute(same)).scalar():
        raise conflict("Цей номер уже має інше замовлення")
    o.delivery = {**o.delivery, "ttn": ttn, "manual": True}
    log(db, o, user, "delivery", f"Вписано ТТН {ttn}")
    await db.commit()
    return o


async def marking(db: AsyncSession, refs: list[str], copies: int) -> bytes:
    """One PDF for the chosen orders, in their order; every company opens its own ТТН with its key."""
    if await _switched_off(db):
        raise conflict(OFF)
    found = [s for r in dict.fromkeys(refs) if (s := await _of(db, (await find_order(db, r)).id))]
    if not found:
        raise missing("У вибраних замовлень немає ТТН")
    out = PdfWriter()
    for company in dict.fromkeys(s.company_id for s in found):
        numbers = [s.ttn for s in found if s.company_id == company]
        pdf = await np.marking(await delivery.key_of(db, str(company)), numbers)
        for _ in range(copies):
            out.append(PdfReader(io.BytesIO(pdf)))
    file = io.BytesIO()
    out.write(file)
    return file.getvalue()


# ---------------------------------------------------------------- tracking

def _follow_order(db: AsyncSession, o: Orders, state: str) -> None:
    """«Відправлено» and «Успішно» come by themselves; a refusal is only told, a person decides."""
    if state == "received" and o.status in ("done", "waiting_delivery", "shipped"):
        carried(db, o, "successful", SERVICE, "Отримано клієнтом · НП")
    elif state in ("sent", "transit", "arrived", "courier") and o.status in ("done", "waiting_delivery"):
        carried(db, o, "shipped", SERVICE, "Відвантажено на доставку")


async def _apply(db: AsyncSession, shipment_id: uuid.UUID, a: dict[str, Any]) -> None:
    order_id = (await db.execute(select(Shipments.order_id).where(Shipments.id == shipment_id))).scalar_one_or_none()
    if not order_id:
        return
    o = await db.get(Orders, order_id, with_for_update=True, populate_existing=True)
    # a person might have deleted it while Nova Poshta was answering
    s = await db.get(Shipments, shipment_id, populate_existing=True)
    if not s:
        return
    code = int(a.get("StatusCode") or 0)
    if code == 2 and s.state == "created":
        o.delivery = {**o.delivery, "ttn": None}
        service_log(db, o, SERVICE, "delivery", f"ТТН {s.ttn} видалено в кабінеті Нової Пошти")
        await db.delete(s)
        return
    text = str(a.get("Status") or "")
    if code != 3 and text and text != s.track:
        s.track, s.track_at = text, utcnow()
    state = CODES.get(code)
    s.eta = np.day_of(a.get("ScheduledDeliveryDate")) or s.eta
    if state and state != s.state:
        s.state = state
        service_log(db, o, SERVICE, "delivery", f"ТТН {s.ttn}: {PARCEL[state].lower()}")
        if state == "refused":
            service_comment(db, o, SERVICE, f"↩ Клієнт відмовився від посилки, ТТН {s.ttn}")
    _follow_order(db, o, s.state)


async def refresh(db: AsyncSession) -> None:
    """Asks about every parcel on its way."""
    if not await modules.is_on(db, delivery.MODULE):
        return
    q = select(Shipments).where(Shipments.state.notin_(FINAL), Shipments.created_at > utcnow() - timedelta(days=FOLLOW_DAYS))
    rows = [(s.id, s.ttn, s.data["phone"]) for s in (await db.execute(q.order_by(Shipments.created_at))).scalars()]
    # nothing is locked while Nova Poshta answers
    await db.commit()
    for i in range(0, len(rows), np.TRACK_BATCH):
        part = rows[i : i + np.TRACK_BATCH]
        answers = {str(a.get("Number")): a for a in await np.track([(ttn, phone) for _, ttn, phone in part])}
        for shipment_id, ttn, _ in part:
            if ttn in answers:
                await _apply(db, shipment_id, answers[ttn])
                await db.commit()


async def follow_parcels(sessions, every: float = 1800) -> None:
    """Runs beside the server: every half an hour."""
    while True:
        try:
            async with sessions() as db:
                await refresh(db)
        except Exception as e:  # Nova Poshta may be away, the server must not
            logger.warning("Parcels are not followed: %s", type(e).__name__)
        await asyncio.sleep(every)


async def waiting(db: AsyncSession) -> int:
    """Orders by Nova Poshta that still have no ТТН: «Модулі» tells it before the switch."""
    q = select(Orders).where(Orders.status.notin_((*QUOTES, "canceled", "returned", "shipped", "successful")))
    return sum(o.delivery["type"] == "np" and not o.delivery.get("ttn") and stage(o.status) >= 0 for o in (await db.execute(q)).scalars())
