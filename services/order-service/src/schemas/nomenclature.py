"""Contract of «Номенклатура» of admin-v2 (features/nomenclature/types.ts)."""
import uuid
from datetime import date
from typing import Annotated, Any, Literal, Optional

from pydantic import Field, StringConstraints

from src.schemas.equipment import Carrier, Cost, Currency, Id, Positive, Size
from src.schemas.staff import Camel, Text

Unit = Literal["sheet", "m2", "mp", "pcs", "op"]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
Hours = Annotated[float, Field(ge=0, le=1000, allow_inf_nan=False)]
Hex = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]
Swatches = dict[Text, dict[Text, Annotated[list[Hex], Field(max_length=12)]]]


class Tier(Camel):
    mult: Positive
    # ₴, the price is rounded UP to it
    round: Positive


Tiers = Annotated[list[Tier], Field(min_length=11, max_length=11)]


class RollParams(Camel):
    load_mm: Size
    layout_margin_mm: Size
    side_margin_mm: Size
    roll_waste_mm: Size


class EquipmentBinding(Camel):
    equipment_id: Id
    modes: list[Id] = Field(max_length=100)


class CoatingBinding(Camel):
    group_id: Id
    variants: list[int] = Field(max_length=2000)


class Finishing(Camel):
    print: list[EquipmentBinding] = Field(default=[], max_length=100)
    cut: list[EquipmentBinding] = Field(default=[], max_length=100)
    coatings: list[CoatingBinding] = Field(default=[], max_length=100)


class OptionParam(Camel):
    id: Id
    name: Text
    anchor: Optional[Id] = None


class GroupOption(Camel):
    id: Id
    name: Text
    scheme: Literal["none", "point", "line", "corners"]
    params: list[OptionParam] = Field(max_length=100)


class NodeInput(Camel):
    kind: Literal["folder", "group"]
    name: Text
    parent_id: Optional[uuid.UUID] = None
    # of a new group; the rest of its rules is set in its card
    unit: Optional[Literal["sheet", "m2", "mp", "pcs"]] = None


class NodePatch(Camel):
    name: Optional[Text] = None
    parent_id: Optional[uuid.UUID] = None
    order: Optional[int] = None
    description: Optional[Description] = None


class NodeOut(Camel):
    id: uuid.UUID
    parent_id: Optional[uuid.UUID]
    kind: Literal["folder", "group"]
    name: str
    description: str
    order: int
    count: Optional[int] = None


class GroupBase(Camel):
    name: Text
    folder_id: uuid.UUID
    description: Description = ""
    unit: Unit
    price_from: date
    finishing: Finishing
    roll: Optional[RollParams] = None
    dry_hours: Hours = 0
    options: list[GroupOption] = Field(default=[], max_length=50)
    attributes: list[Text] = Field(default=[], max_length=10)
    swatches: Swatches = {}
    sides: Optional[int] = Field(default=None, ge=1, le=2)
    service: bool = False


class GroupSave(GroupBase):
    tiers: Tiers
    apply_to_items: bool
    keep_individual: bool


class GroupItem(Camel):
    id: int
    name: str
    cost_uah: Optional[float]
    individual: Optional[str]
    # values of the characteristics
    attributes: dict[str, str]


class GroupDetail(GroupBase):
    id: uuid.UUID
    # None without «Фінансові дані»
    tiers: Optional[list[Tier]]
    folder_path: str
    items: list[GroupItem]
    option_products: dict[str, list[str]]


class CostInput(Camel):
    value: Cost
    currency: Currency


# what lies on the shelves: an order may take it below zero; read only for a new position
Rest = Annotated[float, Field(ge=-100_000_000, le=100_000_000, allow_inf_nan=False)]


class SheetSize(Camel):
    id: Id
    w: Size
    h: Size
    stock: Rest = 0


class RollWidth(Camel):
    id: Id
    width: Size
    length_m: Size
    rest_mp: Rest = 0


class CupSpec(Camel):
    height_mm: Positive
    diameter_mm: Positive
    print_width_mm: Positive
    print_height_mm: Positive
    color_handle: bool


class ItemInput(Camel):
    article: Text = ""
    name: Text
    short_name: Text = ""
    # None — not sent, what is written stays
    description: Optional[Description] = None
    group_id: uuid.UUID
    supplier_id: Optional[Id] = None
    carrier: Carrier
    cost: CostInput
    tiers: Optional[Tiers] = None
    finishing: Optional[Finishing] = None
    sizes: list[SheetSize] = Field(default=[], max_length=50)
    roll_widths: list[RollWidth] = Field(default=[], max_length=50)
    roll: Optional[RollParams] = None
    dry_hours: Optional[Hours] = None
    under_order: bool = False
    thickness: Optional[Size] = None
    attributes: dict[Text, Text] = {}
    cup: Optional[CupSpec] = None
    customer_owned: bool = False
    baf_code: Optional[Id] = None


class PriceVersion(Camel):
    from_: date = Field(alias="from")
    cost: Optional[CostInput]
    cost_uah: Optional[float]
    prices: list[float]


class ItemDetail(ItemInput):
    id: int
    cost: Optional[CostInput]  # type: ignore[assignment]
    # for those who do not see the cost and the multipliers
    prices: list[float]
    individual: bool
    price_history: list[PriceVersion]


class WidthRest(Camel):
    width: float
    rest_mp: float


class ItemRow(Camel):
    id: int
    article: str
    name: str
    short_name: str
    group_id: uuid.UUID
    group_name: str
    supplier_id: Optional[str]
    supplier_name: Optional[str]
    carrier: Carrier
    cost: Optional[CostInput]
    cost_uah: Optional[float]
    prices: list[float]
    individual: bool
    equipment: list[str]
    print_defaults: dict[str, Optional[str]]
    stock: float
    stock_by_width: list[WidthRest]
    format: str
    under_order: bool
    scheduled: bool


Action = Literal["keep", "add", "replace", "remove"]


class BulkPrint(Camel):
    action: Action
    equipment_ids: list[Id] = []


class BulkModes(Camel):
    action: Action
    equipment_id: Optional[Id] = None
    modes: list[Id] = []
    default_mode: Optional[Id] = None


class BulkCut(Camel):
    action: Action
    bindings: list[EquipmentBinding] = []


class BulkCoatings(Camel):
    action: Action
    group_ids: list[Id] = []


class BulkDry(Camel):
    action: Literal["keep", "replace"]
    hours: Hours = 0


class BulkAssign(Camel):
    item_ids: list[int] = Field(max_length=5000)
    print: BulkPrint
    modes: BulkModes
    cut: BulkCut
    coatings: BulkCoatings
    dry: BulkDry = BulkDry(action="keep")


class ItemsPage(Camel):
    total: int
    items: list[ItemRow]
    next_cursor: Optional[str] = Field(alias="next_cursor")
    counts: dict[str, int]


class EquipmentPage(Camel):
    total: int
    items: list[Any]
    next_cursor: Optional[str] = Field(alias="next_cursor")
    counts: dict[str, int]
