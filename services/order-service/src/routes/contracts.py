"""«Договори» and the public offer; the answers are of admin-v2 features/contracts/types.ts."""
import uuid
from datetime import date
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db
from src.models.contract import Contracts
from src.models.user import Users
from src.schemas.contract import (
    AddendumInput,
    ContractDraft,
    ContractPatch,
    ContractSettings,
    DocumentRef,
    EndInput,
    FileRef,
    PublishInput,
    SectionsInput,
    SendContract,
    SignContract,
    TemplateCopy,
)
from src.services import contracts, offer
from src.services.access import role_of
from src.services.files import file_url, save_file, stored_file
from src.services.order_base import OFFICE, forbidden, sees_prices
from src.services.rights import require_right
from src.services.staff import bad, today

router = APIRouter(tags=["contracts"])
FILE_MB = 20


async def office(user: Users = Depends(require_right("clients")), db: AsyncSession = Depends(get_db)) -> Users:
    """A contract is about money: who does not see prices does not see it."""
    if role_of(user) not in OFFICE or not await sees_prices(db, user):
        raise forbidden("Немає доступу до договорів")
    return user


async def admin(user: Users = Depends(office)) -> Users:
    """Texts and settings."""
    if role_of(user) != "admin":
        raise forbidden("Змінює лише адміністратор")
    return user


def _list(value: Optional[str]) -> Optional[set[str]]:
    """«none» — nothing is chosen, so nothing is found."""
    return set(value.split(",")) if value else None


async def _query(
    q: str = Query("", max_length=200),
    states: Optional[str] = None,
    pay: Optional[str] = None,
    seller_id: Optional[uuid.UUID] = Query(None, alias="sellerId"),
    buyer_id: Optional[uuid.UUID] = Query(None, alias="buyerId"),
    manager: Optional[str] = None,
    until: Optional[date] = None,
    over: bool = False,
) -> dict[str, Any]:
    return {
        "q": q, "states": _list(states), "pay": _list(pay), "seller_id": seller_id, "buyer_id": buyer_id, "manager": manager,
        "until": until, "over": over,
    }


@router.get("/contracts")
async def list_contracts(
    query: dict = Depends(_query), cursor: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db), _: Users = Depends(office),
):
    rows = await contracts.journal(db, query)
    after = cursor + limit
    return {"items": rows[cursor:after], "total": len(rows), "next_cursor": str(after) if after < len(rows) else None}


@router.get("/contracts/count")
async def count_contracts(query: dict = Depends(_query), db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return {"count": len(await contracts.journal(db, query))}


@router.get("/contracts/managers")
async def managers(db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return sorted((await db.execute(select(Contracts.manager_name).distinct())).scalars())


@router.get("/contracts/buyers")
async def buyers(q: str = Query("", max_length=200), id: Optional[uuid.UUID] = None, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await contracts.buyers(db, q, id)


@router.post("/contracts", status_code=status.HTTP_201_CREATED)
async def create(body: ContractDraft, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.create(db, user, body))


@router.get("/contracts/{contract_id}")
async def one(contract_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await contracts.view(db, await contracts.find(db, contract_id))


@router.patch("/contracts/{contract_id}")
async def patch(contract_id: uuid.UUID, body: ContractPatch, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.patch(db, user, contract_id, body))


@router.delete("/contracts/{contract_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove(contract_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    await contracts.remove(db, contract_id)


@router.get("/contracts/{contract_id}/history")
async def history(contract_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await contracts.history(db, await contracts.find(db, contract_id))


@router.get("/contracts/{contract_id}/text")
async def text(contract_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await contracts.text_view(db, await contracts.find(db, contract_id))


def _sections(body: SectionsInput) -> list[dict]:
    return [s.model_dump() for s in body.sections]


@router.post("/contracts/{contract_id}/text/preview")
async def preview(contract_id: uuid.UUID, body: SectionsInput, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    """How the text will look with these changes; nothing is saved."""
    return await contracts.text_view(db, await contracts.find(db, contract_id), _sections(body))


@router.post("/contracts/{contract_id}/send")
async def send(contract_id: uuid.UUID, body: SendContract, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.send(db, user, contract_id, body))


@router.post("/contracts/{contract_id}/recall")
async def recall(contract_id: uuid.UUID, body: DocumentRef, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.recall(db, user, contract_id, body.addendum_id))


@router.post("/contracts/{contract_id}/sign")
async def sign(contract_id: uuid.UUID, body: SignContract, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.sign(db, user, contract_id, body))


@router.post("/contracts/{contract_id}/addenda", status_code=status.HTTP_201_CREATED)
async def add_addendum(contract_id: uuid.UUID, body: AddendumInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.add_addendum(db, user, contract_id, body))


@router.delete("/contracts/{contract_id}/addenda/{addendum_id}")
async def remove_addendum(contract_id: uuid.UUID, addendum_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.remove_addendum(db, user, contract_id, addendum_id))


@router.post("/contracts/{contract_id}/end")
async def end(contract_id: uuid.UUID, body: EndInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.end(db, user, contract_id, body))


@router.post("/contracts/{contract_id}/files")
async def add_file(contract_id: uuid.UUID, body: FileRef, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await contracts.view(db, await contracts.add_file(db, user, contract_id, body.id))


@router.post("/contract-files", status_code=status.HTTP_201_CREATED)
async def upload(file: UploadFile = File(...), db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    """PDF or a picture; a contract gets the id of the file."""
    kind = file.content_type or ""
    if kind != "application/pdf" and not kind.startswith("image/"):
        raise bad("Потрібен PDF або зображення")
    f = await save_file(db, file, user.id, FILE_MB)
    return {"id": f.id, "name": f.name, "size": f.size}


@router.get("/contract-files/{file_id}")
async def download(file_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return {"url": file_url((await stored_file(db, file_id)).id)}


# ---------------------------------------------------------------- settings and templates

@router.get("/contract-settings")
async def settings(db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await contracts.settings_of(db)


@router.put("/contract-settings")
async def save_settings(body: ContractSettings, db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await contracts.save_settings(db, body)


@router.get("/contract-templates")
async def templates(db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await contracts.template_rows(db)


@router.post("/contract-templates", status_code=status.HTTP_201_CREATED)
async def copy_template(body: TemplateCopy, db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await contracts.copy_template(db, body.name)


@router.get("/contract-templates/{template_id}")
async def template(template_id: str, db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await contracts.template_text(db, await contracts.template(db, template_id))


@router.put("/contract-templates/{template_id}")
async def save_template(template_id: str, body: SectionsInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await contracts.template_text(db, await contracts.save_template(db, await contracts.template(db, template_id), _sections(body)))


@router.post("/contract-templates/{template_id}/preview")
async def preview_template(template_id: str, body: SectionsInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await contracts.template_text(db, await contracts.template(db, template_id), _sections(body))


# ---------------------------------------------------------------- the public offer

@router.get("/offer")
async def valid_offer(db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    """The version in force today; null — nothing is published yet."""
    return offer.version_out(await offer.valid_on(db, today()))


@router.get("/offer/versions")
async def offer_versions(db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await offer.rows(db)


@router.get("/offer/versions/{version}")
async def offer_version(version: int, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await offer.one(db, version)


@router.get("/offer/draft")
async def offer_draft(db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await offer.text_view(db)


@router.put("/offer/draft")
async def save_offer(body: SectionsInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    await offer.save(db, _sections(body))
    return await offer.text_view(db)


@router.post("/offer/draft/preview")
async def preview_offer(body: SectionsInput, db: AsyncSession = Depends(get_db), _: Users = Depends(admin)):
    return await offer.text_view(db, _sections(body))


@router.post("/offer/publish")
async def publish_offer(body: PublishInput, db: AsyncSession = Depends(get_db), user: Users = Depends(admin)):
    return await offer.publish(db, user, body)


@router.get("/contacts/{contact_id}/offer-acceptances")
async def acceptances(contact_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(office)):
    return await offer.acceptances(db, contact_id)
