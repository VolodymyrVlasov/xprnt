"""Contract of «Обладнання» of admin-v2 (features/equipment/types.ts)."""
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal, Optional

from pydantic import Field, StringConstraints

from src.schemas.staff import Camel, Text

Currency = Literal["EUR", "USD", "UAH"]
Carrier = Literal["sheet", "roll"]
Status = Literal["working", "repair"]
Size = Annotated[float, Field(ge=0, le=1e6, allow_inf_nan=False)]
Positive = Annotated[float, Field(gt=0, le=1e9, allow_inf_nan=False)]
Cost = Annotated[float, Field(ge=0, le=1e7, allow_inf_nan=False)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
Id = Annotated[str, StringConstraints(max_length=64)]


class Margins(Camel):
    top: Size = 0
    bottom: Size = 0
    left: Size = 0
    right: Size = 0


class LengthUnits(Camel):
    max_length_mm: Positive
    units: Positive


class EquipmentOption(Camel):
    # empty — a new option
    id: Id = ""
    name: Text
    required: bool = False
    toggleable: bool = True
    max_length_mm: Optional[Size] = None
    cost: Cost
    currency: Currency = "EUR"
    multipliers: list[Positive] = Field(min_length=11, max_length=11)
    rounding: list[Positive] = Field(min_length=11, max_length=11)
    # the least quantity of an order, in the units of the machine
    min_units: Optional[Size] = None
    # printed sides: 4+0 — 1, 4+4 — 2
    sides: Optional[int] = Field(default=None, ge=1, le=2)
    # what the plotter cuts: the sticker only, also the backing, a sticker pack
    cut_type: Optional[Literal["kiss", "die", "pack"]] = None


class OptionOut(EquipmentOption):
    """Without «Фінансові дані» there is no cost, without «Вартість у замовленнях» — no prices."""

    cost: Optional[float]  # type: ignore[assignment]
    multipliers: Optional[list[float]]  # type: ignore[assignment]
    rounding: Optional[list[float]]  # type: ignore[assignment]
    prices: Optional[list[float]]


class TrainingMaterial(Camel):
    id: Id = ""
    type: Literal["link", "file"]
    title: Text
    url: Optional[Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]] = None
    file_id: Optional[uuid.UUID] = None
    file_name: Optional[Text] = None
    size: Optional[int] = Field(default=None, ge=0)


class EquipmentInput(Camel):
    name: Text
    short_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=10)] = ""
    description: LongText = ""
    # empty — the branch chosen in the header
    branch_id: Id = ""
    folder_id: Optional[uuid.UUID] = None
    image_id: Optional[uuid.UUID] = None
    icon: Optional[Id] = None
    carrier: Carrier
    min_w: Optional[Size] = None
    min_h: Optional[Size] = None
    max_w: Optional[Size] = None
    max_h: Optional[Size] = None
    roll_min_w: Optional[Size] = None
    roll_max_w: Optional[Size] = None
    margins: Margins = Margins()
    length_units: list[LengthUnits] = Field(default=[], max_length=50)
    unit: Text = ""
    amort_cost: Optional[Cost] = None
    amort_currency: Currency = "EUR"
    # a guillotine lives for millions of cuts
    amort_units: Optional[Annotated[float, Field(ge=0, le=1e9, allow_inf_nan=False)]] = None
    options: list[EquipmentOption] = Field(default=[], max_length=100)
    training_materials: list[TrainingMaterial] = Field(default=[], max_length=100)


class EquipmentDetail(EquipmentInput):
    id: uuid.UUID
    options: list[OptionOut]  # type: ignore[assignment]
    status: Status
    image_url: Optional[str]


class EquipmentRow(Camel):
    id: uuid.UUID
    name: str
    short_name: str
    image_url: Optional[str]
    icon: Optional[str]
    branch_id: uuid.UUID
    folder_id: Optional[uuid.UUID]
    carrier: Carrier
    options: list[str]
    status: Status


class DuplicateInput(Camel):
    branch_id: Optional[uuid.UUID] = None


class FolderMove(Camel):
    folder_id: Optional[uuid.UUID]


class FolderInput(Camel):
    name: Optional[Text] = None
    parent_id: Optional[uuid.UUID] = None


class FolderOut(Camel):
    id: uuid.UUID
    parent_id: Optional[uuid.UUID]
    name: str
    order: int
    count: int = 0


class EventInput(Camel):
    type: Literal["breakdown", "restored"]
    comment: LongText
    photo_ids: list[uuid.UUID] = Field(default=[], max_length=20)
    repair_cost: Optional[Cost] = None
    currency: Optional[Currency] = None
    order_id: Optional[Id] = None
    order_item_id: Optional[Id] = None


class EventOut(Camel):
    id: uuid.UUID
    equipment_id: uuid.UUID
    type: Literal["breakdown", "restored", "moved"]
    comment: str
    photos: list[dict[str, Any]]
    repair_cost: Optional[float]
    currency: Optional[Currency]
    repair_cost_uah: Optional[float]
    order_id: Optional[str]
    order_item_id: Optional[str]
    at: datetime
    author: str
