"""What a calculation takes: the product of the constructor, the values picked by the manager, and the
nomenclature and equipment they refer to. camelCase JSON, the same fields as in admin-v2
features/constructor/types.ts; fields the calculation does not need are ignored.
"""
from typing import Annotated, Literal, Optional, Union

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, FiniteFloat
from pydantic.alias_generators import to_camel


def _sane(x: float) -> float:
    if x and not 1e-9 <= abs(x) <= 1e9:
        raise ValueError("число поза межами: від 0,000000001 до 1 000 000 000")
    return x


#: millimetres, pieces, prices: a number that cannot overflow the arithmetic
Num = Annotated[FiniteFloat, AfterValidator(_sane)]


class Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


# ---------------------------------------------------------------- nomenclature and equipment

Carrier = Literal["sheet", "roll"]


class EquipmentBinding(Model):
    equipment_id: str
    #: options of the machine in priority order
    modes: list[str]


class CoatingBinding(Model):
    group_id: str
    variants: list[int]


class Finishing(Model):
    print: list[EquipmentBinding] = []
    cut: list[EquipmentBinding] = []
    coatings: list[CoatingBinding] = []


class RollWaste(Model):
    load_mm: Num
    layout_margin_mm: Num
    side_margin_mm: Num
    roll_waste_mm: Num


class OptionParam(Model):
    id: str
    name: str


class GroupOption(Model):
    id: str
    name: str
    scheme: str = "none"
    params: list[OptionParam]


class SourceGroup(Model):
    id: str
    name: str
    unit: Literal["sheet", "m2", "mp", "pcs", "op"]
    finishing: Finishing
    roll: Optional[RollWaste] = None
    #: coating groups: 2 = 1+1 (hot), 1 = 1+0 (cold)
    sides: Optional[int] = None
    options: list[GroupOption] = []


class SheetFormat(Model):
    w: Num
    h: Num


class RollWidth(Model):
    width: Num
    length_m: Num


class SourceItem(Model):
    id: int
    name: str
    group_id: str
    carrier: Carrier
    #: sheet formats, the first is the default
    sizes: list[SheetFormat]
    #: in priority order
    roll_widths: list[RollWidth]
    thickness: Optional[Num] = None
    attributes: dict[str, str] = {}
    #: own finishing instead of the finishing of the group
    finishing: Optional[Finishing] = None
    roll: Optional[RollWaste] = None
    #: 11 tier prices, ₴
    prices: list[Num] = Field(min_length=11, max_length=11)
    #: on the shelf and reserved by orders: only for the warnings of the check
    stock: Num = 0
    reserve: Num = 0
    #: the paper of the client costs nothing
    customer_owned: bool = False


class SourceOption(Model):
    id: str
    name: str
    required: bool
    toggleable: bool
    max_length_mm: Optional[Num] = None
    #: printed sides of a print option
    sides: Num
    #: minimal quantity (metres of DTF film)
    min_units: Num
    #: on the backing, through it, or a sticker pack
    cut_type: Optional[Literal["kiss", "die", "pack"]] = None
    prices: list[Num] = Field(min_length=11, max_length=11)


class Margins(Model):
    top: Num
    bottom: Num
    left: Num
    right: Num


class LengthUnits(Model):
    max_length_mm: Num
    units: Num


class SourceMachine(Model):
    id: str
    short_name: str
    carrier: Carrier
    min_w: Optional[Num] = None
    min_h: Optional[Num] = None
    max_w: Optional[Num] = None
    max_h: Optional[Num] = None
    roll_min_w: Optional[Num] = None
    roll_max_w: Optional[Num] = None
    margins: Margins
    length_units: list[LengthUnits]
    unit: str
    status: Literal["working", "repair"] = "working"
    options: list[SourceOption]


class Sources(Model):
    groups: list[SourceGroup]
    items: list[SourceItem]
    machines: list[SourceMachine]


# ---------------------------------------------------------------- parameters of a product


class Range(Model):
    min: Num
    max: Num
    step: Num = 1


class SizeField(Range):
    enabled: bool


class SizePreset(Model):
    name: str = ""
    width: Num
    height: Num
    diameter: Num
    radius: Num


class SizeFields(Model):
    width: SizeField
    height: SizeField
    diameter: SizeField
    radius: SizeField


class SizeParam(Model):
    type: Literal["size"]
    fields: SizeFields
    presets: list[SizePreset]
    default_preset: Optional[int] = None
    allow_custom: bool = True


class GroupRef(Model):
    """Exclusions are stored, so new items of the group are switched on"""

    group_id: str
    excluded_item_ids: list[int] = []


class MaterialConfig(Model):
    groups: list[GroupRef]
    default_item_id: Optional[int] = None


class MaterialParam(MaterialConfig):
    type: Literal["material"]


class OptionsConfig(Model):
    """Options come from the finishing of the materials; key = name of the option"""

    disabled_option_keys: list[str] = []
    order: list[str] = []
    default_option_key: Optional[str] = None
    required: bool


class PrintParam(OptionsConfig):
    type: Literal["print"]


class CutParam(OptionsConfig):
    type: Literal["cut"]


class CoatingConfig(Model):
    disabled_item_ids: list[int] = []
    order: list[int] = []
    allow_different_sides: bool
    default_item_id: Optional[int] = None


class CoatingParam(CoatingConfig):
    type: Literal["coating"]


class WorkOption(Model):
    option_id: str
    enabled: bool
    param_ids: list[str]
    default_param_id: Optional[str] = None
    #: scheme «Точка»: from the edge to the centre of the point
    edge_mm: Optional[Num] = None


class WorkGroup(GroupRef):
    default_item_id: Optional[int] = None
    per: Literal["item", "sheet", "order"]
    ask_count: bool
    max_count: Num
    default_count: Num
    options: list[WorkOption] = []


class WorksParam(Model):
    type: Literal["post", "custom"]
    groups: list[WorkGroup]


class MultiRun(Model):
    enabled: bool = False
    presets: list[Num] = []


class QuantityParam(Range):
    type: Literal["quantity", "sets"]
    default: Num
    multi_run: MultiRun = MultiRun()


class PagesRange(Range):
    default: Num


class PartParam(Model):
    type: Literal["cover", "block", "insert"]
    optional: bool
    pages: PagesRange
    material: MaterialConfig
    print: OptionsConfig
    #: None: no coating in this part
    coating: Optional[CoatingConfig] = None


class BindingItem(Model):
    item_id: int
    enabled: bool
    type: Literal["staple", "glue", "spring"]
    min_pages: Num
    max_pages: Num
    multiple: Num


class BindingParam(Model):
    type: Literal["binding"]
    items: list[BindingItem]
    default_item_id: Optional[int] = None


class VariantAttribute(Model):
    key: str
    placement: Literal["choice", "rows", "columns"]
    disabled_values: list[str] = []
    default: Optional[str] = None


class VariantsParam(Model):
    """T-shirt or cup: items picked by the characteristics of their group"""

    type: Literal["shirt", "cup"]
    groups: list[GroupRef]
    attributes: list[VariantAttribute] = []
    default_item_id: Optional[int] = None


PlaceKey = Literal["front", "back", "sleeveLeft", "sleeveRight", "wrap", "face"]


class PlaceItem(Model):
    key: PlaceKey
    enabled: bool


class PlacePreset(Model):
    width: Num
    height: Num


class PlacesParam(Model):
    type: Literal["places"]
    items: list[PlaceItem]
    seam_gap_mm: Num = 0
    #: the plate of the heat press limits one print together with the printer
    press_id: Optional[str] = None
    presets: list[PlacePreset] = []
    default_keys: list[PlaceKey] = []
    default_preset: Optional[int] = None


class ToggleItem(Model):
    item_id: int
    enabled: bool


class StretchParam(Model):
    type: Literal["stretch"]
    default: bool
    wrap_mm: Num
    frames: list[ToggleItem]
    default_frame_id: Optional[int] = None


class FixingParam(Model):
    type: Literal["fixing"]
    items: list[ToggleItem]
    default_item_id: Optional[int] = None


Param = Annotated[
    Union[
        SizeParam,
        MaterialParam,
        PrintParam,
        CutParam,
        CoatingParam,
        WorksParam,
        QuantityParam,
        PartParam,
        BindingParam,
        VariantsParam,
        PlacesParam,
        StretchParam,
        FixingParam,
    ],
    Field(discriminator="type"),
]


class Extra(Model):
    """extra nomenclature: the name is a variable and a field of `result`"""

    name: str
    item_id: Optional[int] = None


class Calculation(Model):
    code: str = Field(max_length=100_000)
    extras: list[Extra] = []


class Tech(Model):
    bleed_mm: Num
    gap_mm: Num
    makeready: Num
    #: may an item lie turned by 90°
    rotate: bool


class Product(Model):
    """what a price depends on"""

    template_key: Optional[Literal["sheet", "booklet", "sticker", "wide", "tshirt", "cup", "canvas"]] = None
    #: each type at most once
    params: list[Param]
    calculation: Calculation
    tech: Tech


# ---------------------------------------------------------------- values of the calculator


class SizeValue(Model):
    preset: Optional[int] = None
    width: Num
    height: Num
    diameter: Num
    radius: Num


class SheetValue(Model):
    width_mm: Num
    height_mm: Num


class WorkValue(Model):
    """a row of «Постобробка» or «Персоналізація»"""

    class Choice(Model):
        option_id: str
        param_id: str

    group_id: str
    item_id: int
    count: Num
    options: list[Choice] = []


class PartValues(Model):
    enabled: bool
    pages: Num
    material_id: Optional[int] = None
    print_key: Optional[str] = None
    coating_front_id: Optional[int] = None
    coating_back_id: Optional[int] = None
    machine_id: Optional[str] = None
    #: own sheet size instead of the size of the material
    sheet: Optional[SheetValue] = None


class InsertValues(PartValues):
    #: even page of the block the insert goes after
    after_page: Num


class Parts(Model):
    cover: Optional[PartValues] = None
    block: Optional[PartValues] = None


class ShirtValue(Model):
    choice: dict[str, str] = {}
    #: size table: item id → quantity
    cells: dict[int, Num] = {}


class CupValue(Model):
    group_id: Optional[str] = None
    item_id: Optional[int] = None


class PlaceValue(Model):
    key: PlaceKey
    #: 2, 3…: one more print on the same side
    part: Optional[int] = None
    width: Num
    height: Num


class CalcValues(Model):
    """Everything is optional: what is not sent takes the default of the product, null means «not selected»"""

    size: Optional[SizeValue] = None
    material_id: Optional[int] = None
    print_key: Optional[str] = None
    cut_key: Optional[str] = None
    coating_front_id: Optional[int] = None
    coating_back_id: Optional[int] = None
    sheet: Optional[SheetValue] = None
    #: print machine picked by hand; null: by the priority of the nomenclature
    machine_id: Optional[str] = None
    post: Optional[list[WorkValue]] = None
    custom: Optional[list[WorkValue]] = None
    quantity: Optional[Num] = None
    sets: Optional[Num] = None
    parts: Optional[Parts] = None
    inserts: Optional[list[InsertValues]] = None
    binding_id: Optional[int] = None
    shirt: Optional[ShirtValue] = None
    cup: Optional[CupValue] = None
    places: Optional[list[PlaceValue]] = None
    stretch: Optional[bool] = None
    frame_id: Optional[int] = None
    fixing_id: Optional[int] = None

    def over(self, defaults: "CalcValues") -> "CalcValues":
        """these values on top of the defaults"""
        return defaults.model_copy(update={name: getattr(self, name) for name in self.model_fields_set})


# ---------------------------------------------------------------- the whole product: its check before it is switched on


class Example(Model):
    """a control example with the price entered by hand"""

    id: str
    label: str
    values: CalcValues
    expected: Optional[Num] = None
    #: unit prices (field → ₴) of the day the expected price was entered
    prices: dict[str, Num] = {}


class CheckedCalculation(Calculation):
    examples: list[Example] = Field(default=[], max_length=50)


class TechRule(Model):
    option_key: str
    value: str


class CheckedTech(Tech):
    safe_mm: Num
    size_tolerance_mm: Num
    min_dpi: Num
    tac_max: Num
    color_models: list[str]
    formats: list[str]
    spring_zone_mm: Num
    rules: list[TechRule] = []


class CheckedProduct(Product):
    name: str = ""
    category_id: Optional[str] = None
    calculation: CheckedCalculation
    tech: CheckedTech
