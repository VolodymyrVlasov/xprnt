"""«Фінанси» → «Розподіл коштів»: what is kept and sent; the counting itself is in distribution.py."""
import uuid
from typing import Any, Optional

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.distribution import FundDistributions, FundObligations
from src.models.module import PanelSettings
from src.models.user import Users
from src.schemas.distribution import FinanceSetup, ObligationInput, SaveInput
from src.services import modules, telegram
from src.services.access import full_name, utcnow
from src.services.channels import cursor_of
from src.services.distribution import calculate
from src.services.staff import bad, conflict, missing

SETUP = "finance"
NEWEST = (FundDistributions.day.desc(), FundDistributions.created_at.desc())
CHANGED = "Розрахунок уже змінили в іншому вікні: відкрийте його ще раз"


# ---------------------------------------------------------------- partners, accounts, payees

async def setup(db: AsyncSession) -> FinanceSetup:
    row = await db.get(PanelSettings, SETUP)
    return FinanceSetup(**(row.value if row else {}))


async def save_setup(db: AsyncSession, b: FinanceSetup) -> FinanceSetup:
    partners = {p.id for p in b.partners}
    if b.partners and sum(round(p.share * 100) for p in b.partners) != 10000:
        raise bad("Частки партнерів мають давати 100 %")
    if b.default_payer_id not in {None, *partners} or not {p.payer_id for p in b.payees} <= {None, *partners}:
        raise bad("Такого партнера вже немає: оновіть сторінку")
    value = b.model_dump(mode="json", by_alias=True)
    row = await db.get(PanelSettings, SETUP)
    if row:
        row.value = value
    else:
        db.add(PanelSettings(key=SETUP, value=value))
    await db.commit()
    return b


# ---------------------------------------------------------------- obligations

async def _last_rows(db: AsyncSession) -> dict[str, dict[str, Any]]:
    """The latest saved payment of every obligation. A skipped one counts too: its day is over."""
    out: dict[str, dict[str, Any]] = {}
    for d in (await db.execute(select(FundDistributions).order_by(*NEWEST))).scalars():
        counted = {p["id"]: p for p in d.result["payments"]}
        for p in d.input["payments"]:
            if (key := p["obligationId"]) and key not in out:
                done = counted[p["id"]]
                out[key] = {"date": d.day, "due": p["due"] or d.day, "amount": done["amount"], "loan": p["loan"], "remaining": done["remaining"]}
    return out


async def obligations(db: AsyncSession) -> list[dict[str, Any]]:
    last = await _last_rows(db)
    rows = (await db.execute(select(FundObligations).order_by(FundObligations.created_at))).scalars()
    return [{**r.data, "id": str(r.id), "last": last.get(str(r.id))} for r in rows]


async def save_obligation(db: AsyncSession, obligation_id: uuid.UUID, b: ObligationInput) -> dict[str, Any]:
    if b.goal.sum is not None and b.goal.done > b.goal.sum:
        raise bad("Сплачено більше, ніж уся сума")
    if b.goal.count is not None and b.goal.made > b.goal.count:
        raise bad("Зроблено більше платежів, ніж усього")
    row = await db.get(FundObligations, obligation_id)
    if not row:
        row = FundObligations(id=obligation_id)
        db.add(row)
    row.data = b.model_dump(mode="json", by_alias=True)
    await db.commit()
    return next(x for x in await obligations(db) if x["id"] == str(obligation_id))


async def remove_obligation(db: AsyncSession, obligation_id: uuid.UUID) -> None:
    """Its payments stay in the history as they were."""
    if row := await db.get(FundObligations, obligation_id):
        await db.delete(row)
        await db.commit()


# ---------------------------------------------------------------- distributions

def _view(d: FundDistributions) -> dict[str, Any]:
    return {"id": str(d.id), "version": d.version, "input": d.input, "result": d.result, "author": d.author, "updated_at": d.updated_at, "sent_at": d.sent_at}


def _row(d: FundDistributions) -> dict[str, Any]:
    name = {p["id"]: p["name"] for p in d.input["partners"]}
    r = d.result
    return {
        "id": str(d.id), "date": d.day, "total": r["total"], "rest": r["rest"],
        "payments": round(sum(p["amount"] for p in r["payments"]), 2), "payouts": round(sum(p["amount"] for p in r["payouts"]), 2),
        "transfers": [{"from": name[t["from"]], "to": name[t["to"]], "amount": t["amount"]} for t in r["transfers"]],
        "author": d.author, "sent_at": d.sent_at,
    }


async def page(db: AsyncSession, cursor: int, limit: int) -> dict[str, Any]:
    total = (await db.execute(select(func.count()).select_from(FundDistributions))).scalar_one()
    rows = (await db.execute(select(FundDistributions).order_by(*NEWEST).offset(cursor).limit(limit))).scalars()
    return {"total": total, "items": [_row(d) for d in rows], "next_cursor": str(cursor + limit) if cursor + limit < total else None}


async def latest(db: AsyncSession) -> Optional[dict[str, Any]]:
    d = (await db.execute(select(FundDistributions).order_by(*NEWEST).limit(1))).scalar_one_or_none()
    return _view(d) if d else None


async def _locked(db: AsyncSession, distribution_id: uuid.UUID) -> Optional[FundDistributions]:
    return await db.get(FundDistributions, distribution_id, with_for_update=True, populate_existing=True)


async def one(db: AsyncSession, distribution_id: uuid.UUID) -> dict[str, Any]:
    if not (d := await db.get(FundDistributions, distribution_id)):
        raise missing("Розрахунок не знайдено")
    return _view(d)


async def save(db: AsyncSession, user: Users, distribution_id: uuid.UUID, b: SaveInput) -> dict[str, Any]:
    value = b.input.model_dump(mode="json", by_alias=True)
    d = await _locked(db, distribution_id)
    if d and not b.version and d.input == value:
        # the answer to the first request was lost
        return _view(d)
    if b.version and not d:
        raise missing("Розрахунок уже видалено")
    if d and d.version != b.version:
        raise conflict(CHANGED)
    result = calculate(value)
    if result["errors"]:
        raise bad(result["errors"][0])
    if not d:
        d = FundDistributions(id=distribution_id, version=0)
        db.add(d)
    d.day, d.input, d.result, d.version, d.author = b.input.date, value, result, d.version + 1, full_name(user)
    await db.commit()
    await db.refresh(d)
    return _view(d)


async def remove(db: AsyncSession, distribution_id: uuid.UUID) -> None:
    if d := await _locked(db, distribution_id):
        await db.delete(d)
        await db.commit()


# ---------------------------------------------------------------- the group of Telegram

async def chats(db: AsyncSession) -> dict[str, Any]:
    groups = ((await cursor_of(db, "telegram")) or {}).get("groups", {})
    return {"connected": await modules.is_on(db, "telegram"), "groups": [{"id": k, "name": v} for k, v in groups.items()]}


async def send(db: AsyncSession, distribution_id: uuid.UUID, text: str) -> dict[str, Any]:
    d = await db.get(FundDistributions, distribution_id)
    if not d:
        raise missing("Розрахунок не знайдено")
    chat_id = (await setup(db)).chat_id
    if not chat_id:
        raise conflict("Виберіть чат у «Партнерах і рахунках»")
    token = await modules.secret_of(db, "telegram") if await modules.is_on(db, "telegram") else None
    if not token:
        raise conflict("Telegram не підключено в «Модулях»")
    try:
        await telegram.send(token, chat_id, None, text, None)
    except telegram.NotSent as e:
        raise conflict(str(e))
    except telegram.Unknown:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Telegram не відповів: перевірте в чаті, чи прийшло повідомлення")
    # the version stays: nothing of the distribution is changed
    d.sent_at = utcnow()
    await db.commit()
    await db.refresh(d)
    return _view(d)
