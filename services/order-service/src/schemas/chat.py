"""Contract of «Чати» and the bell of admin-v2 (features/chats/types.ts, types/notifications.ts): camelCase."""
import uuid
from datetime import datetime
from typing import Annotated, Literal, Optional

from pydantic import Field, StringConstraints

from src.schemas.module import AiSettings
from src.schemas.staff import Camel, StaffRole, Text

Channel = Literal["telegram", "whatsapp", "viber", "instagram", "email"]
Tab = Literal["clients", "internal"]
EventKey = Literal[
    "client_message", "waiting", "mention", "colleague_message", "assigned", "status", "urgent", "payment_error",
    "unknown_payment", "preflight", "breakdown", "module", "new_order",
]
MessageText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=10_000)]


class RoleAccess(Camel):
    clients: Literal["none", "read", "reply"]
    scope: Literal["all", "own"]
    first: Tab


class ReplyTemplate(Camel):
    id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    name: Text
    text: Annotated[str, StringConstraints(max_length=4000)]
    whatsapp: Optional[Literal["approved", "review"]] = None


class AutoReply(Camel):
    on: bool
    text: Annotated[str, StringConstraints(max_length=4000)]


class ChatRules(Camel):
    """What is stored of the settings; the channels and the AI are modules."""

    access: dict[StaffRole, RoleAccess]
    by_order: bool
    default_assignee_id: str
    sla_minutes: int
    events: dict[EventKey, dict[StaffRole, bool]]
    auto: AutoReply
    templates: Annotated[list[ReplyTemplate], Field(max_length=200)]


class RulesChange(Camel):
    access: Optional[dict[StaffRole, RoleAccess]] = None
    by_order: Optional[bool] = None
    default_assignee_id: Optional[str] = None
    sla_minutes: Optional[int] = None
    events: Optional[dict[EventKey, dict[StaffRole, bool]]] = None
    auto: Optional[AutoReply] = None
    templates: Optional[Annotated[list[ReplyTemplate], Field(max_length=200)]] = None
    ai: Optional[AiSettings] = None


class ChannelOut(Camel):
    channel: Channel
    account: str
    connected: bool
    enabled: bool
    checked_at: Optional[datetime]
    # false — the program cannot work with this channel yet
    supported: bool
    imap: str = ""
    smtp: str = ""


class ChatSettings(ChatRules):
    channels: list[ChannelOut]
    ai: AiSettings


class ConnectInput(Camel):
    account: Text = ""
    key: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] = ""
    imap: Text = ""
    smtp: Text = ""


class ChatFile(Camel):
    name: Annotated[str, StringConstraints(min_length=1, max_length=300)]
    size: int = Field(ge=0)
    # `url` and `preview` are made by the server
    id: Optional[uuid.UUID] = None


class Outgoing(Camel):
    channel: Channel
    text: MessageText = ""
    file: Optional[ChatFile] = None
    template_id: Optional[str] = None


class StartInput(Outgoing):
    contact_id: uuid.UUID


class ChatPatch(Camel):
    order_number: Optional[str] = None
    assignee_id: Optional[uuid.UUID] = None
    settled: bool = False


class NewContact(Camel):
    name: Text
    phone: Text = ""


class LinkInput(Camel):
    contact_id: Optional[uuid.UUID] = None
    contact: Optional[NewContact] = None


class UnlinkInput(Camel):
    channel: Channel
    address: Annotated[str, StringConstraints(max_length=320)]


class RoomInput(Camel):
    member_ids: Annotated[list[uuid.UUID], Field(max_length=200)]
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""


class RoomSay(Camel):
    text: MessageText = ""
    file: Optional[ChatFile] = None


class ReadInput(Camel):
    ids: Annotated[list[uuid.UUID], Field(max_length=1000)] = []
    order: Optional[str] = None
    all: bool = False
