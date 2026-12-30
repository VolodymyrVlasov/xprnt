"""The public offer: a draft, the versions that were published, and who has agreed to them.

There is always a next version to work on: until it is saved the draft is a copy of the newest text.
"""
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.client import CompanyMembers
from src.models.contract import Contracts, OfferVersions
from src.models.module import PanelSettings
from src.models.order import Orders
from src.models.user import Users
from src.schemas.contract import PublishInput
from src.services import contracts
from src.services.access import aware, full_name, utcnow
from src.services.contract_text import TEXTS, build_sheet, text_problems
from src.services.order_base import day_text, short_name
from src.services.order_docs import missing_of
from src.services.panel import _save, _saved
from src.services.staff import KYIV, bad, conflict, missing, today
from src.services.terms import NOT_SOLD

DRAFT = "offerDraft"


async def versions(db: AsyncSession) -> list[OfferVersions]:
    """The newest first."""
    return list((await db.execute(select(OfferVersions).order_by(OfferVersions.version.desc()))).scalars())


async def valid_on(db: AsyncSession, day: date) -> Optional[OfferVersions]:
    q = select(OfferVersions).where(OfferVersions.from_ <= day).order_by(OfferVersions.from_.desc()).limit(1)
    return (await db.execute(q)).scalar_one_or_none()


def version_out(v: Optional[OfferVersions]) -> Optional[dict[str, Any]]:
    return v and {
        "version": v.version, "from": v.from_.isoformat(), "title": v.title, "sections": v.sections, "sheet": v.sheet,
        "publishedBy": v.published_by, "publishedAt": aware(v.published_at), "reviewedBy": v.reviewed_by,
    }


async def one(db: AsyncSession, version: int) -> dict[str, Any]:
    v = await db.get(OfferVersions, version)
    if not v:
        raise missing("Версію не знайдено")
    return version_out(v)  # type: ignore[return-value]


async def draft(db: AsyncSession) -> dict[str, Any]:
    if saved := await _saved(db, DRAFT):
        return saved
    last = next(iter(await versions(db)), None)
    first = TEXTS["offer"]
    return {
        "version": last.version + 1 if last else 1, "title": last.title if last else first["title"],
        "sections": last.sections if last else first["sections"], "updatedAt": None,
    }


def _without_contract() -> Any:
    """A signed contract is in force instead of the offer."""
    same = or_(Contracts.payer_id == Orders.payer_id, Orders.payer_id.is_(None) & (Contracts.contact_id == Orders.contact_id))
    return ~exists().where(Contracts.state == "signed", same)


async def rows(db: AsyncSession) -> list[dict[str, Any]]:
    day, found = today(), await versions(db)
    valid = await valid_on(db, day)
    out = []
    if not found or await _saved(db, DRAFT):
        next_ = (await draft(db))["version"]
        out.append({"version": next_, "from": None, "to": None, "state": "draft", "publishedBy": None, "reviewedBy": None, "orders": None})
    after: Optional[date] = None
    for v in found:
        where = [Orders.status.not_in(NOT_SOLD), _without_contract(), Orders.created_at >= datetime.combine(v.from_, time(), KYIV).astimezone(timezone.utc)]
        if after:
            where.append(Orders.created_at < datetime.combine(after, time(), KYIV).astimezone(timezone.utc))
        out.append({
            "version": v.version, "from": v.from_.isoformat(), "to": (after - timedelta(days=1)).isoformat() if after else None,
            "state": "valid" if valid and v.version == valid.version else "planned" if v.from_ > day else "old",
            "publishedBy": v.published_by, "reviewedBy": v.reviewed_by,
            "orders": (await db.execute(select(func.count()).select_from(Orders).where(*where))).scalar_one(),
        })
        after = v.from_
    return out


def _sheet(o: contracts.Office, title: str, sections: list[dict], from_: Optional[date]) -> dict[str, Any]:
    sellers = _sellers(o)
    names = [f"ФОП {c.name}" if c.form == "fop" else f"ТОВ «{c.name}»" for c in sellers]
    values = {
        **o.values, "sellers": (", " if len(names) > 2 else " і ").join(names),
        "sellers_details": f"{'; '.join(contracts.details(c) for c in sellers)}.", **({"offer_date": day_text(from_)} if from_ else {}),
    }
    return build_sheet(title, sections, values)


def _sellers(o: contracts.Office) -> list[Any]:
    by = {str(i): c for i, c in o.own.items()}
    return [by[i] for i in o.settings["offerSellers"] if i in by]


async def text_view(db: AsyncSession, sections: Optional[list[dict]] = None) -> dict[str, Any]:
    d, o, valid = await draft(db), await contracts.office_of(db), await valid_on(db, today())
    sections = d["sections"] if sections is None else sections
    lost = [short_name(c) for c in _sellers(o) if missing_of(c)]
    if not _sellers(o):
        problem = [{"kind": "seller", "text": "Виберіть продавців оферти"}]
    else:
        problem = [{"kind": "seller", "text": f"Бракує реквізитів: {', '.join(lost)}"}] if lost else []
    return {
        "title": f"Публічна оферта: версія {d['version']}", "sections": sections, "sheet": _sheet(o, d["title"], sections, None),
        "problems": [*text_problems(sections, d["title"], "offer"), *contracts.office_problem(o, sections), *problem],
        "before": {"version": valid.version, "sections": valid.sections} if valid else None,
    }


async def save(db: AsyncSession, sections: list[dict]) -> None:
    d = await draft(db)
    contracts.check_whole(sections, d["title"])
    await _save(db, DRAFT, {**d, "sections": sections, "updatedAt": utcnow().isoformat()})


async def publish(db: AsyncSession, user: Users, b: PublishInput) -> dict[str, Any]:
    d, last = await draft(db), next(iter(await versions(db)), None)
    if problems := (await text_view(db))["problems"]:
        raise conflict(problems[0]["text"])
    if not b.reviewed or not b.reviewed_by:
        raise bad("Текст має перевірити юрист: вкажіть, хто перевірив")
    if not b.from_ or b.from_ < today():
        raise bad("Версія діє від сьогодні або пізніше")
    if last and b.from_ <= last.from_:
        raise bad(f"Версія {last.version} діє з {day_text(last.from_)}: вкажіть пізнішу дату")
    v = OfferVersions(
        version=d["version"], from_=b.from_, title=d["title"], sections=d["sections"],
        sheet=_sheet(await contracts.office_of(db), d["title"], d["sections"], b.from_), published_by=full_name(user), published_at=utcnow(),
        reviewed_by=b.reviewed_by,
    )
    db.add(v)
    if row := await db.get(PanelSettings, DRAFT):
        await db.delete(row)
    await db.commit()
    return version_out(v)  # type: ignore[return-value]


async def acceptances(db: AsyncSession, contact_id: uuid.UUID) -> list[dict[str, Any]]:
    """How a contact has agreed to the offer: every paid order without a contract."""
    companies = select(CompanyMembers.company_id).where(CompanyMembers.contact_id == contact_id, CompanyMembers.is_main_contact, CompanyMembers.until.is_(None))
    q = select(Orders).where(
        Orders.payment_status == "paid", Orders.total > 0, or_(Orders.contact_id == contact_id, Orders.payer_id.in_(companies)), _without_contract()
    )
    found = await versions(db)
    out = []
    for o in (await db.execute(q.order_by(Orders.created_at.desc()).limit(500))).scalars():
        day = aware(o.created_at).astimezone(KYIV).date()
        v = next((v for v in found if v.from_ <= day), None)
        way = "site" if o.source == "W" else {"bank": "bank", "cash": "office", "card": "office"}.get(o.payment_method or "", "link")
        if v:
            out.append({"version": v.version, "at": aware(o.created_at), "way": way, "orderNumber": o.number})
    return out


async def sellers_now(db: AsyncSession) -> set[str]:
    """Own companies on whose behalf the offer is in force today."""
    return set((await contracts.settings_of(db))["offerSellers"]) if await valid_on(db, today()) else set()
