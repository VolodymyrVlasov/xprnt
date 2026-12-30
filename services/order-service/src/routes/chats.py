"""«Чати» and the bell."""
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.user import Users
from src.schemas.chat import (
    ChannelOut,
    ChatPatch,
    ChatSettings,
    ConnectInput,
    LinkInput,
    Outgoing,
    ReadInput,
    RoomInput,
    RoomSay,
    RulesChange,
    StartInput,
    UnlinkInput,
)
from src.services import bell, channels, chat_settings, chats, clients, modules, rooms
from src.services.access import STAFF_ROLES, full_name, role_of, roles_of
from src.services.files import file_out, save_file
from src.services.rights import require_right
from src.services.staff import conflict

router = APIRouter(tags=["chats"])
allowed = require_right("chats")
staff = require_role(*STAFF_ROLES)
admin = [Depends(require_role("admin"))]
FILE_MB = 50


@router.get("/chats/context")
async def context(db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)) -> dict[str, Any]:
    rules, on = await chat_settings.rules_of(db), await chat_settings.channels_on(db)
    return {
        "access": await chat_settings.access_of(db, user), "channels": [c for c in chat_settings.CHANNELS if c in on],
        "templates": rules.templates, "slaMinutes": rules.sla_minutes,
        "people": [{"id": u.id, "name": full_name(u), "role": role_of(u), "roles": roles_of(u)} for u in await chat_settings.people(db)],
    }


@router.get("/chats/unread")
async def unread(db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return {"clients": await chats.unread_total(db, user), "internal": sum(r["unread"] for r in await rooms.rows(db, user))}


@router.get("/chats/incoming")
async def incoming(db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)) -> list[dict]:
    events, roles = (await chat_settings.rules_of(db)).events, roles_of(user)
    out = await chats.incoming(db, user) if any(events["client_message"].get(r) for r in roles) else []
    return out + (await rooms.incoming(db, user) if any(events["colleague_message"].get(r) for r in roles) else [])


@router.post("/chats/files", status_code=status.HTTP_201_CREATED)
async def upload_file(file: UploadFile = File(), db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)) -> dict[str, Any]:
    """Uploaded first, then named in the message by its id."""
    return file_out(await save_file(db, file, user.id, FILE_MB))


# ---------------------------------------------------------------- settings

@router.get("/chats/settings", response_model=ChatSettings, dependencies=admin)
async def get_settings(db: AsyncSession = Depends(get_db)):
    return await chat_settings.settings_of(db)


@router.put("/chats/settings", response_model=ChatSettings, dependencies=admin)
async def put_settings(body: RulesChange, db: AsyncSession = Depends(get_db)):
    return await chat_settings.save(db, body)


@router.get("/chats/ai/log", dependencies=admin)
async def ai_log() -> list[dict]:
    """No model answers clients yet."""
    return []


@router.post("/chats/channels/{channel}/connect", response_model=ChannelOut, dependencies=admin)
async def connect(channel: str, body: ConnectInput, db: AsyncSession = Depends(get_db)):
    return await channels.connect(db, channel, body)


@router.post("/chats/channels/{channel}/disconnect", response_model=ChannelOut, dependencies=admin)
async def disconnect(channel: str, db: AsyncSession = Depends(get_db)):
    return await channels.disconnect(db, channel)


@router.post("/chats/channels/{channel}/check", response_model=ChannelOut, dependencies=admin)
async def check(channel: str, db: AsyncSession = Depends(get_db)):
    await channels.one_known(db, channel)
    result = await modules.check_service(db, channel)
    if not result.ok:
        raise conflict(result.text)
    return await channels.one_known(db, channel)


# ---------------------------------------------------------------- internal

@router.get("/chats/internal")
async def list_rooms(tab: str = "all", q: str = Query("", max_length=200), db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await rooms.listed(db, user, tab, q)


@router.post("/chats/internal")
async def new_room(body: RoomInput, response: Response, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    room_id, new = await rooms.create(db, user, body)
    response.status_code = status.HTTP_201_CREATED if new else status.HTTP_200_OK
    return {"id": room_id}


@router.get("/chats/internal/{room_id}/messages")
async def room_messages(room_id: str, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await rooms.messages(db, user, room_id)


@router.post("/chats/internal/{room_id}/messages", status_code=status.HTTP_201_CREATED)
async def say(room_id: str, body: RoomSay, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await rooms.say(db, user, room_id, body)


@router.post("/chats/internal/{room_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def read_room(room_id: str, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    await rooms.read(db, user, room_id)


# ---------------------------------------------------------------- clients

@router.get("/chats/contacts")
async def search_contacts(q: str = Query("", max_length=200), db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await chats.contacts_to_write(db, user, q)


@router.get("/chats/reach")
async def reach(contactId: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    await chats.may_reply(db, user)
    return await chats.reach(db, await clients.get_client(db, "contacts", contactId))


@router.get("/chats")
async def list_chats(
    tab: Literal["all", "waiting", "mine"] = "all", channel: str = "", q: str = Query("", max_length=200),
    db: AsyncSession = Depends(get_db), user: Users = Depends(allowed),
):
    return await chats.listed(db, user, tab, channel or None, q)


@router.post("/chats", status_code=status.HTTP_201_CREATED)
async def start_chat(body: StartInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await chats.start(db, user, body)


@router.get("/chats/{chat_id}")
async def get_chat(chat_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await chats.view(db, user, await chats.one(db, user, chat_id, reply=False))


@router.patch("/chats/{chat_id}")
async def patch_chat(chat_id: uuid.UUID, body: ChatPatch, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await chats.change(db, user, chat_id, body)


@router.post("/chats/{chat_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def read_chat(chat_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    c = await chats.one(db, user, chat_id, reply=False)
    await rooms.mark_read(db, user, str(c.id))
    await db.commit()


@router.post("/chats/{chat_id}/messages", status_code=status.HTTP_201_CREATED)
async def send_message(chat_id: uuid.UUID, body: Outgoing, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await chats.answer(db, user, chat_id, body)


@router.post("/chats/{chat_id}/auto")
async def ai_answer(chat_id: uuid.UUID, _: Users = Depends(allowed)):
    raise conflict("Відповіді ШІ ще не підключено")


@router.post("/chats/{chat_id}/link")
async def link_chat(chat_id: uuid.UUID, body: LinkInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await chats.link_by(db, user, chat_id, body)


@router.post("/chats/{chat_id}/unlink")
async def unlink_channel(chat_id: uuid.UUID, body: UnlinkInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await chats.unlink(db, user, chat_id, body)


# ---------------------------------------------------------------- the bell

@router.get("/notifications")
async def notifications(
    tab: str = "all", limit: int = Query(50, ge=1, le=500), db: AsyncSession = Depends(get_db), user: Users = Depends(staff)
):
    return await bell.listed(db, user, tab, limit)


@router.patch("/notifications/read")
async def read_notifications(body: ReadInput, db: AsyncSession = Depends(get_db), user: Users = Depends(staff)):
    return {"unread": await bell.mark(db, user, body)}
