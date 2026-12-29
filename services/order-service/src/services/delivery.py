"""«Модулі → Нова Пошта»: a key and a sender per own company, defaults of a new ТТН.

All of it is entered by the admin: the row «np» of `modules` keeps {connections: {company id: …}, defaults}, the key itself
is encrypted in `module_keys`.
"""
import uuid
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from src.models.module import ModuleKeys, Modules
from src.models.staff import OwnCompanies
from src.schemas.module import CheckResult
from src.schemas.shipment import Connection, ConnectionInput, Defaults, DeliverySettings
from src.services import modules, novaposhta
from src.services.order_base import own_companies
from src.services.staff import bad, missing
from src.utils.phone import normalize_phone, validate_phone

MODULE = "np"
USUAL = {"payer": "recipient", "description": "Поліграфічна продукція", "length": 30, "width": 20, "height": 10, "weight": 1}


async def _saved(db: AsyncSession) -> dict:
    row = await db.get(Modules, MODULE)
    return row.settings if row else {}


async def defaults(db: AsyncSession) -> Defaults:
    """The sender of the parcels of all orders is one company; until it is chosen — the main one."""
    companies = await own_companies(db)
    main = next((c for c in companies if c.is_default), companies[0] if companies else None)
    values = {**USUAL, "senderId": str(main.id) if main else "", **(await _saved(db)).get("defaults", {})}
    return Defaults.model_validate(values)


async def connection(db: AsyncSession, company_id: str) -> Optional[dict]:
    """{contact, phone, city, point, locker, senderRef, contactRef}"""
    return (await _saved(db)).get("connections", {}).get(company_id)


async def key_of(db: AsyncSession, company_id: str) -> str:
    key = await modules.secret_of(db, MODULE, company_id)
    if not key:
        raise bad("Ключ Нової Пошти не читається: введіть його ще раз у «Модулях»")
    return key


async def settings_view(db: AsyncSession) -> DeliverySettings:
    ends = {k.scope: k.key_end for k in await modules._keys(db, MODULE)}
    found = (await _saved(db)).get("connections", {})
    connections = {i: Connection.model_validate({**c, "keyEnd": ends[i]}) for i, c in found.items() if i in ends}
    return DeliverySettings(connections=connections, defaults=await defaults(db))


async def save_defaults(db: AsyncSession, b: Defaults) -> None:
    if not all((b.length, b.width, b.height, b.weight)):
        raise bad("Вкажіть вагу й розміри упаковки")
    if not b.description:
        raise bad("Вкажіть опис вантажу")
    if b.sender_id not in {str(c.id) for c in await own_companies(db)}:
        raise bad("Виберіть відправника")
    row = await modules._row(db, MODULE)
    row.settings = {**row.settings, "defaults": b.model_dump(by_alias=True)}
    await db.commit()


async def _company(db: AsyncSession, company_id: uuid.UUID) -> str:
    if not await db.get(OwnCompanies, company_id):
        raise missing("Компанію не знайдено")
    return str(company_id)


async def _checked(db: AsyncSession, scope: str, b: ConnectionInput) -> dict:
    """The connection as it is stored: the key works, the cabinet has this contact person, the points take parcels in."""
    if not b.contact or not validate_phone(b.phone) or not b.city or not b.point:
        raise bad("Заповніть контакт, телефон і відділення")
    if b.key and (len(b.key) < 8 or not b.key.isascii() or not b.key.isalnum()):
        raise bad("Ключ закороткий" if len(b.key) < 8 else "У ключі зайві знаки")
    if not b.key and not await db.get(ModuleKeys, (MODULE, scope)):
        raise bad("Введіть ключ API")
    key = b.key or await key_of(db, scope)
    phone = normalize_phone(b.phone)
    sender = await novaposhta.sender(key)
    contact = await novaposhta.sender_contact(key, sender, b.contact, phone)
    city = await novaposhta.find_city(b.city)
    if not city:
        raise bad(f"Міста «{b.city}» немає в довіднику Нової Пошти")
    labels = {}
    for name, text in (("point", b.point), ("locker", b.locker)):
        point = await novaposhta.find_point(city, text) if text else None
        if text and not (point and point.takes_in):
            raise bad(f"«{text}» не приймає посилок")
        labels[name] = point.label if point else ""
    return {"contact": b.contact, "phone": phone, "city": city.label, **labels, "senderRef": sender, "contactRef": contact}


async def check(db: AsyncSession, company_id: uuid.UUID, b: ConnectionInput) -> CheckResult:
    scope = await _company(db, company_id)
    try:
        await _checked(db, scope, b)
    except novaposhta.HTTPException as e:
        return CheckResult(ok=False, text=str(e.detail))
    return CheckResult(ok=True, text="Звʼязок є")


async def connect(db: AsyncSession, company_id: uuid.UUID, b: ConnectionInput) -> None:
    scope = await _company(db, company_id)
    values = await _checked(db, scope, b)
    row = await modules._row(db, MODULE)
    row.settings = {**row.settings, "connections": {**row.settings.get("connections", {}), scope: values}}
    if b.key:
        await modules.save_secret(db, MODULE, b.key, scope)
    await db.commit()
    await modules.check_service(db, MODULE)


async def disconnect(db: AsyncSession, company_id: uuid.UUID) -> None:
    scope = str(company_id)
    row = await modules._row(db, MODULE)
    row.settings = {**row.settings, "connections": {k: v for k, v in row.settings.get("connections", {}).items() if k != scope}}
    key = await db.get(ModuleKeys, (MODULE, scope))
    if key:
        await db.delete(key)
    row.error = row.checked_at = None
    await db.commit()
    if await modules._keys(db, MODULE):
        await modules.check_service(db, MODULE)
