"""What the forms of «Склад» send (features/stock/types.ts of admin-v2)."""
import uuid
from datetime import date
from typing import Annotated, Literal, Optional

from pydantic import Field, StringConstraints

from src.schemas.equipment import Id
from src.schemas.staff import Camel, Text

Long = Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]
Amount = Annotated[float, Field(ge=0, le=10_000_000, allow_inf_nan=False)]

CountReason = Literal["Брак не списано", "Помилка накладної", "Помилка підрахунку", "Інше"]


class PlaceLine(Camel):
    id: Id
    item_id: int
    size_id: Id


class ReceiptLine(PlaceLine):
    packs: Amount
    per_pack: Amount
    price: Optional[Amount] = None
    scan_id: Optional[Id] = None
    check: bool = False


class ReceiptSave(Camel):
    branch_id: Optional[uuid.UUID] = None
    supplier_id: Optional[Id] = None
    invoice_no: Text = ""
    date: date
    update_cost: bool = True
    comment: Long = ""
    lines: list[ReceiptLine] = Field(max_length=1000)
    skipped: list[Id] = Field(default=[], max_length=1000)
    post: bool = False


class WriteoffBody(Camel):
    branch_id: Optional[uuid.UUID] = None
    balance_id: Annotated[str, StringConstraints(max_length=100)]
    roll: Optional[Id] = None
    qty: Amount
    reason: Text = ""
    comment: Long = ""


class CountStart(Camel):
    branch_id: Optional[uuid.UUID] = None
    scope: Literal["all", "groups", "items"]
    group_ids: list[str] = Field(default=[], max_length=2000)
    balance_ids: list[str] = Field(default=[], max_length=10_000)
    show_book: bool = True


class FactInput(Camel):
    text: Optional[Annotated[str, StringConstraints(max_length=200)]] = None
    reason: Optional[CountReason] = None


class TransferLine(PlaceLine):
    roll: Optional[Id] = None
    qty: Amount


class TransferSave(Camel):
    from_branch_id: uuid.UUID
    to_branch_id: uuid.UUID
    comment: Long = ""
    lines: list[TransferLine] = Field(max_length=1000)
    send: bool = False


class TransferAccept(Camel):
    received: dict[str, Amount]


class CloseRoll(Camel):
    # mm left on the core
    actual_core_mm: Amount


class WriteOffTake(Camel):
    """Material of an order canceled on the press."""

    balance_id: Annotated[str, StringConstraints(max_length=100)]
    qty: Amount
