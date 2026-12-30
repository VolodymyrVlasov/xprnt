"""«Чати»: conversations with clients from every channel, internal rooms, the bell and messages about orders."""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSON, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database import Base
from src.models.base import TimestampMixin, _utcnow

Uuid = PG_UUID(as_uuid=True)
Moment = DateTime(timezone=True)


class Chats(TimestampMixin, Base):
    """One client — one conversation over all channels; without a contact nobody has linked the person yet."""

    __tablename__ = "chats"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    contact_id: Mapped[Optional[uuid.UUID]] = mapped_column("contactId", Uuid, ForeignKey("contacts.id"), unique=True, nullable=True)
    # the number of the order it is about
    order_number: Mapped[Optional[str]] = mapped_column("orderNumber", String(16), nullable=True)
    # chosen by a person; empty — by the settings
    assignee_id: Mapped[Optional[uuid.UUID]] = mapped_column("assigneeId", Uuid, ForeignKey("users.id"), nullable=True)
    # the last message of a person; empty — nobody has written yet, the conversation is not in the list
    last_at: Mapped[Optional[datetime]] = mapped_column("lastAt", Moment, index=True, nullable=True)
    # the first message of the client nobody has answered
    waiting_since: Mapped[Optional[datetime]] = mapped_column("waitingSince", Moment, index=True, nullable=True)

    identities: Mapped[list["ChatIdentities"]] = relationship(order_by="ChatIdentities.created_at", lazy="selectin")


class ChatIdentities(Base):
    """The person in one channel."""

    __tablename__ = "chat_identities"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    chat_id: Mapped[uuid.UUID] = mapped_column("chatId", Uuid, ForeignKey("chats.id"), index=True, nullable=False)
    channel: Mapped[str] = mapped_column(String(16), nullable=False)
    # how the service knows the person: a mailbox, a chat of the bot, "connection:chat" of Telegram for business
    external_id: Mapped[str] = mapped_column("externalId", String(320), nullable=False)
    # what a manager sees: @nickname, phone, mailbox
    address: Mapped[str] = mapped_column(String(320), nullable=False)
    # as the person calls themselves there
    name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    # their last message: the channels count the time for an answer from it
    last_in_at: Mapped[Optional[datetime]] = mapped_column("lastInAt", Moment, nullable=True)
    # e-mail: subject and ids of the last letter, so an answer stays in its thread
    thread: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column("createdAt", Moment, default=_utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("channel", "externalId"),)


class ChatMessages(Base):
    __tablename__ = "chat_messages"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    chat_id: Mapped[uuid.UUID] = mapped_column("chatId", Uuid, ForeignKey("chats.id"), nullable=False)
    identity_id: Mapped[uuid.UUID] = mapped_column("identityId", Uuid, ForeignKey("chat_identities.id"), index=True, nullable=False)
    channel: Mapped[str] = mapped_column(String(16), nullable=False)
    # in, out, system
    direction: Mapped[str] = mapped_column(String(8), nullable=False)
    text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    file: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    at: Mapped[datetime] = mapped_column(Moment, nullable=False)
    author_id: Mapped[Optional[uuid.UUID]] = mapped_column("authorId", Uuid, ForeignKey("users.id"), nullable=True)
    author: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    auto: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # the order sent for confirmation: its text has prices
    confirm: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    order_number: Mapped[Optional[str]] = mapped_column("orderNumber", String(16), nullable=True)
    # the id in the service: the same message never comes twice
    external_id: Mapped[Optional[str]] = mapped_column("externalId", String(500), nullable=True)
    # sending — asked of the service now; sent; unknown — it has not answered, the message may have gone
    state: Mapped[str] = mapped_column(String(8), default="sent", nullable=False)
    # when it came here: a letter may be read later than it was written
    created_at: Mapped[datetime] = mapped_column("createdAt", Moment, default=_utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("identityId", "externalId"), Index("ix_chat_messages_chat", "chatId", "at"))


class ChatReads(Base):
    """What a person has seen: a conversation with a client, a room, or "order:O-0001"."""

    __tablename__ = "chat_reads"

    user_id: Mapped[uuid.UUID] = mapped_column("userId", Uuid, ForeignKey("users.id"), primary_key=True)
    room: Mapped[str] = mapped_column(String(64), primary_key=True)
    at: Mapped[datetime] = mapped_column(Moment, nullable=False)


class ChatRooms(TimestampMixin, Base):
    """Internal conversations; the conversation about an order is its comments."""

    __tablename__ = "chat_rooms"

    # "all" and "shop" are made by the program
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    title: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    # ids of the people; NULL — everybody
    member_ids: Mapped[Optional[list]] = mapped_column("memberIds", JSON(none_as_null=True), nullable=True)


class RoomMessages(Base):
    __tablename__ = "chat_room_messages"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    room_id: Mapped[str] = mapped_column("roomId", String(36), ForeignKey("chat_rooms.id"), nullable=False)
    author_id: Mapped[uuid.UUID] = mapped_column("authorId", Uuid, ForeignKey("users.id"), nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    file: Mapped[Optional[dict]] = mapped_column(JSON(none_as_null=True), nullable=True)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)

    __table_args__ = (Index("ix_chat_room_messages_room", "roomId", "at"),)


class Notifications(Base):
    """The bell of one person."""

    __tablename__ = "notifications"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column("userId", Uuid, ForeignKey("users.id"), nullable=False)
    type: Mapped[str] = mapped_column(String(16), nullable=False)
    # one event is told once: the wait of a client, the failure of a module
    key: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    actor: Mapped[str] = mapped_column(String, nullable=False)
    title: Mapped[str] = mapped_column(String, nullable=False)
    text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # {order, equipmentId, chatId, moduleId, room}: what it opens
    link: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    __table_args__ = (UniqueConstraint("userId", "key"), Index("ix_notifications_user", "userId", "at"))


class Outbox(Base):
    """Automatic messages to clients before they go, and documents offered for printing (services/outbox.py)."""

    __tablename__ = "outbox"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    # an event of «Повідомлення», or invoice, waybill
    event: Mapped[str] = mapped_column(String(16), nullable=False)
    # telegram, email, sms, print; empty — not chosen yet
    channel: Mapped[str] = mapped_column(String(16), default="", nullable=False)
    # who caused it; empty — the program: money from the bank
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column("userId", Uuid, ForeignKey("users.id"), nullable=True)
    # new, count, paused, morning, print, sending, sent
    state: Mapped[str] = mapped_column(String(8), nullable=False)
    # when it goes; when it went; when the sending began
    at: Mapped[datetime] = mapped_column(Moment, nullable=False)


class OrderSends(Base):
    """«Надіслати клієнту»: when the order went to the client for confirmation."""

    __tablename__ = "order_sends"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_id: Mapped[uuid.UUID] = mapped_column("orderId", Uuid, ForeignKey("orders.id"), index=True, nullable=False)
    at: Mapped[datetime] = mapped_column(Moment, default=_utcnow, nullable=False)
    author: Mapped[str] = mapped_column(String, nullable=False)
    channel: Mapped[str] = mapped_column(String(16), nullable=False)
    address: Mapped[str] = mapped_column(String(320), nullable=False)
    # a digest of what the client has seen: another one — the order has changed since
    state: Mapped[str] = mapped_column(String(64), nullable=False)
