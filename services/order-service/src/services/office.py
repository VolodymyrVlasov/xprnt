"""«Курси валют» and «Довідники»."""
import asyncio
import logging
import math
import uuid
from datetime import datetime
from typing import Optional

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.models.equipment import Equipment
from src.models.nomenclature import NomItems
from src.models.office import DictionaryRows, ExchangeRates, RateRules
from src.models.stock import StockDocs
from src.models.user import Users
from src.schemas.office import Dictionaries, DictionaryRow, NbuRates, Rates, RatesChange, RatesInput, RatesPreview, RatesState
from src.services.nomenclature import load_groups, reprice, tiers_of
from src.services.pricing import Fx, amort_per_unit, cost_uah, option_prices, tier_prices
from src.services.staff import bad, conflict, today

logger = logging.getLogger(__name__)

NBU_URL = "https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json"
BY_NBU = "За НБУ"

LISTS = {
    "suppliers": "Постачальники",
    "cancel_reasons": "Причини скасування",
    "back_reasons": "Причини повернення на попередній стан",
    "reprint_reasons": "Причини передруку",
    "refund_reasons": "Причини повернення грошей",
}
# suppliers are entered by hand, the reasons are only a start
FIRST_REASONS = {
    "cancel_reasons": ["Клієнт відмовився", "Не вдалося звʼязатися з клієнтом", "Дубль замовлення", "Немає матеріалу", "Інше"],
    "back_reasons": ["Помилка в макеті", "Брак друку / обробки", "Запит клієнта на зміни", "Помилка менеджера", "Немає матеріалу", "Інше"],
    "reprint_reasons": ["Брак друку", "Брак порізки", "Брак ламінації", "Брак матеріалу", "Помилка підготовки макета з нашої вини", "Пошкодження при доставці"],
    "refund_reasons": ["Брак", "Клієнт відмовився", "Помилка в замовленні", "Інше"],
}


# ---------------------------------------------------------------- rates

async def _last_rates(db: AsyncSession) -> Optional[ExchangeRates]:
    return (await db.execute(select(ExchangeRates).order_by(ExchangeRates.id.desc()).limit(1))).scalar_one_or_none()


async def current_fx(db: AsyncSession) -> dict[str, float]:
    row = await _last_rates(db)
    if row:
        return {"EUR": row.eur, "USD": row.usd, "UAH": 1}
    return {"EUR": float(settings.EUR_UAH_RATE), "USD": float(settings.USD_UAH_RATE), "UAH": 1}


async def _rule(db: AsyncSession, lock: bool = False) -> RateRules:
    q = select(RateRules).where(RateRules.id == 1)
    rule = (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
    if not rule:
        rule = RateRules(id=1, mode="manual", reserve_pct=0)
        if lock:
            db.add(rule)
            await db.flush()
    return rule


def with_reserve(nbu: float, pct: float) -> float:
    """always up to a kopiyka"""
    return math.ceil(nbu * (100 + pct) - 1e-6) / 100


async def rates_state(db: AsyncSession) -> RatesState:
    rule = await _rule(db)
    fx = await current_fx(db)
    history = (await db.execute(select(ExchangeRates).order_by(ExchangeRates.id.desc()).limit(100))).scalars()
    nbu = None
    if rule.nbu_date and rule.nbu_eur and rule.nbu_usd:
        nbu = NbuRates(date=rule.nbu_date, rates=Rates(EUR=rule.nbu_eur, USD=rule.nbu_usd))
    return RatesState(
        mode=rule.mode,
        reserve_pct=rule.reserve_pct,
        rates=Rates(EUR=fx["EUR"], USD=fx["USD"]),
        nbu=nbu,
        history=[RatesChange(at=h.at, rates=Rates(EUR=h.eur, USD=h.usd), author=h.author) for h in history],
    )


async def _set_rates(db: AsyncSession, eur: float, usd: float, author: str) -> None:
    last = await _last_rates(db)
    if last and (last.eur, last.usd) == (eur, usd):
        return
    db.add(ExchangeRates(eur=eur, usd=usd, author=author))
    await db.flush()
    await reprice(db, {"EUR": eur, "USD": usd, "UAH": 1})


async def save_rates(db: AsyncSession, b: RatesInput, author: str) -> None:
    rule = await _rule(db, lock=True)
    eur, usd = b.rates.EUR, b.rates.USD
    if b.mode == "daily":
        if not rule.nbu_eur or not rule.nbu_usd:
            raise bad("Курсу НБУ ще немає: сайт банку не відповів")
        eur, usd = with_reserve(rule.nbu_eur, b.reserve_pct), with_reserve(rule.nbu_usd, b.reserve_pct)
        author = BY_NBU
    rule.mode, rule.reserve_pct = b.mode, b.reserve_pct
    await _set_rates(db, eur, usd, author)
    await db.commit()


async def fetch_nbu() -> tuple[datetime, float, float]:
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.get(NBU_URL)
        r.raise_for_status()
    rows = {x["cc"]: x for x in r.json() if x["cc"] in ("EUR", "USD")}
    eur, usd = (float(rows[c]["rate"]) for c in ("EUR", "USD"))
    if not (0 < eur < 1000 and 0 < usd < 1000):
        raise ValueError(f"Wrong rates of the National Bank: {eur}, {usd}")
    return datetime.strptime(rows["EUR"]["exchangedate"], "%d.%m.%Y"), eur, usd


async def refresh_nbu(db: AsyncSession) -> None:
    """Asks the National Bank; the own rates follow it in the mode «daily» and on a fresh installation."""
    at, eur, usd = await fetch_nbu()
    rule = await _rule(db, lock=True)
    rule.nbu_date, rule.nbu_eur, rule.nbu_usd = at.date(), eur, usd
    if rule.mode == "daily" or not await _last_rates(db):
        await _set_rates(db, with_reserve(eur, rule.reserve_pct), with_reserve(usd, rule.reserve_pct), BY_NBU)
    await db.commit()


async def follow_nbu(sessions, every: float = 3600) -> None:
    """Runs beside the server."""
    while True:
        try:
            async with sessions() as db:
                await refresh_nbu(db)
        except Exception as e:  # the bank may be away for hours, the server must not
            logger.warning("No rates of the National Bank: %r", e)
        await asyncio.sleep(every)


async def preview_rates(db: AsyncSession, next_: Rates) -> RatesPreview:
    """How many prices change with other rates."""
    was = await current_fx(db)
    fx: Fx = {"EUR": next_.EUR, "USD": next_.USD, "UAH": 1}
    groups = await load_groups(db)
    day = today()
    items = list((await db.execute(select(NomItems))).scalars())

    def item_at(i: NomItems, f: Fx) -> list[float]:
        return tier_prices(cost_uah(i.cost, i.currency, f), tiers_of(i, groups[i.group_id], day))

    machines = list((await db.execute(select(Equipment))).scalars())
    options = [(e, o) for e in machines for o in e.options]

    def option_at(e: Equipment, o: dict, f: Fx) -> list[float]:
        return option_prices(o, amort_per_unit(e.amort_cost, e.amort_units, e.amort_currency, f), f)

    return RatesPreview(
        items=sum(item_at(i, was) != item_at(i, fx) for i in items),
        items_total=len(items),
        options=sum(option_at(e, o, was) != option_at(e, o, fx) for e, o in options),
        options_total=len(options),
    )


# ---------------------------------------------------------------- dictionaries

async def suppliers(db: AsyncSession) -> list[DictionaryRows]:
    q = select(DictionaryRows).where(DictionaryRows.dictionary == "suppliers").order_by(DictionaryRows.position)
    return list((await db.execute(q)).scalars())


async def dictionaries(db: AsyncSession) -> Dictionaries:
    used = dict((await db.execute(select(NomItems.supplier_id, func.count()).group_by(NomItems.supplier_id))).all())
    out: dict[str, list[DictionaryRow]] = {k: [] for k in LISTS}
    for r in (await db.execute(select(DictionaryRows).order_by(DictionaryRows.position))).scalars():
        out[r.dictionary].append(DictionaryRow(id=r.id, name=r.name, used=used.get(r.id, 0)))
    return Dictionaries(**out)


async def save_dictionaries(db: AsyncSession, user: Users, b: Dictionaries) -> None:
    """Every supplier has a card in «Клієнти»: a new one gets it, another name is written there too."""
    from src.services import people

    sent = {key: getattr(b, key) for key in LISTS}
    for key, rows in sent.items():
        names = [r.name.lower() for r in rows]
        if "" in names:
            raise bad(f"{LISTS[key]}: порожня назва")
        double = next((r.name for i, r in enumerate(rows) if r.name.lower() in names[:i]), None)
        if double:
            raise bad(f"{LISTS[key]}: «{double}» повторюється")
        if not rows and key != "suppliers":
            raise bad(f"{LISTS[key]}: потрібен хоча б один рядок")
    ids = [r.id for rows in sent.values() for r in rows]
    if len(set(ids)) != len(ids):
        raise bad("Рядки довідників повторюються")
    was = {r.id: r for r in (await db.execute(select(DictionaryRows).with_for_update())).scalars()}
    used = set((await db.execute(select(NomItems.supplier_id).distinct())).scalars())
    received = set((await db.execute(select(StockDocs.supplier_id).distinct())).scalars())
    gone: list[tuple[str, Optional[uuid.UUID]]] = []
    for r in was.values():
        if r.id not in ids or (r.id in used | received and all(x.id != r.id for x in b.suppliers)):
            if r.id in used:
                raise conflict(f"«{r.name}» стоїть у позиціях номенклатури")
            if r.id in received:
                raise conflict(f"«{r.name}» стоїть у надходженнях складу")
            await db.delete(r)
            if r.dictionary == "suppliers":
                gone.append(("contacts", r.contact_id) if r.contact_id else ("companies", r.company_id))
    for key, rows in sent.items():
        for position, r in enumerate(rows):
            row = was.get(r.id)
            if row:
                row.dictionary, row.name, row.position = key, r.name, position
            else:
                row = DictionaryRows(id=r.id, dictionary=key, name=r.name, position=position)
                db.add(row)
            if key == "suppliers":
                await db.flush()
                if row.contact_id or row.company_id:
                    await people.rename_card(db, row, user)
                else:
                    await people.supplier_card(db, row, user)
    for kind, client_id in gone:
        if client_id:
            await people.forget_supplier(db, kind, client_id)
    await db.commit()


async def seed_reasons(db: AsyncSession) -> None:
    if (await db.execute(select(DictionaryRows.id).limit(1))).first():
        return
    for key, names in FIRST_REASONS.items():
        for position, name in enumerate(names):
            db.add(DictionaryRows(id=str(uuid.uuid4()), dictionary=key, name=name, position=position))
    await db.commit()
