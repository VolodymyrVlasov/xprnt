"""ТТН of Nova Poshta; the contract is of admin-v2 features/shipments/types.ts."""
import datetime as dt
import uuid
from typing import Annotated, Literal, Optional

from pydantic import Field

from src.schemas.staff import Camel, Text

Kind = Literal["branch", "locker", "address"]
Payer = Literal["recipient", "sender"]
State = Literal["created", "sent", "transit", "arrived", "courier", "received", "refused"]
Size = Annotated[float, Field(ge=0, le=1000, allow_inf_nan=False)]


class Seat(Camel):
    """kg and cm"""

    weight: Size
    length: Size
    width: Size
    height: Size


class QuoteInput(Camel):
    kind: Kind
    city: Text
    seats: list[Seat] = Field(min_length=1, max_length=20)
    declared: Annotated[float, Field(ge=0, le=1_000_000, allow_inf_nan=False)] = 0
    date: dt.date


class ShipmentInput(QuoteInput):
    recipient: Text
    phone: Text
    # a branch or a parcel locker as the directory of the server names it
    point: Text = ""
    street: Text = ""
    house: Text = ""
    flat: Text = ""
    payer: Payer
    description: Text
    sender_city: Text = ""
    sender_point: Text


class Draft(ShipmentInput):
    """A new ТТН filled from the order: what is not known is empty."""


class Quote(Camel):
    cost: float
    eta: Optional[dt.date]


class Track(Camel):
    text: str
    at: dt.datetime


class Shipment(ShipmentInput, Quote):
    ttn: str
    sender_name: str
    state: State
    created_at: dt.datetime
    track: Optional[Track] = None


class ShipmentView(Camel):
    order_number: str
    sender_name: str
    sender_points: list[str]
    shipment: Optional[Shipment]
    draft: Draft
    blocked: Optional[str]
    unpaid: bool
    # after the dispatch the data are changed in the cabinet of Nova Poshta
    scope: Literal["all", "none"]


class NumberInput(Camel):
    ttn: Text


class Defaults(Seat):
    sender_id: str
    payer: Payer
    description: Text


class ConnectionBase(Camel):
    contact: Text
    phone: Text
    city: Text
    point: Text
    locker: Text = ""


class ConnectionInput(ConnectionBase):
    key: Text = ""


class Connection(ConnectionBase):
    key_end: str


class DeliverySettings(Camel):
    connections: dict[uuid.UUID, Connection]
    defaults: Defaults
