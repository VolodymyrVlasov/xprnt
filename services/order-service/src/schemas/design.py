"""Contract of Product Designer (admin-v2 features/designer/types.ts) and of «Лекала» (features/garments/types.ts)."""
import json
import re
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal, Optional, Union, get_args

from pydantic import Field, StringConstraints, field_validator, model_validator

from src.schemas.staff import Camel

Json = dict[str, Any]
Hex = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]
Name = Annotated[str, StringConstraints(max_length=300)]
Side = Literal["front", "back", "sleeveLeft", "sleeveRight", "wrap", "face", "sheetFront", "sheetBack"]
# a picture of our own; another address could follow everyone who opens the design
OWN_FILE = re.compile(r"/api/v1/files/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})")
# the pictures restored from the previews of an order
OWN_PICTURE = re.compile(r"data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/=]*")
DESIGN_BYTES = 10_000_000


def own_file(url: Any) -> Optional[uuid.UUID]:
    m = OWN_FILE.fullmatch(url) if isinstance(url, str) else None
    return uuid.UUID(m[1]) if m else None


# ---------------------------------------------------------------- the editor

class DesignFont(Camel):
    id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    family: Annotated[str, StringConstraints(pattern=r"^[\w -]{1,100}$")]
    weight: int = Field(ge=1, le=1000)
    styles: Name
    ukrainian: bool
    enabled: bool
    url: Optional[str] = None

    @field_validator("url")
    @classmethod
    def _ours(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not own_file(v):
            raise ValueError("Not a file of ours")
        return v


class FileRules(Camel):
    formats: list[Literal["png", "jpg", "jpeg", "webp", "pdf", "svg"]] = Field(min_length=1, max_length=10)
    max_mb: int = Field(ge=1, le=2000)


class DesignSettingsInput(Camel):
    fonts: list[DesignFont] = Field(min_length=1, max_length=200)
    default_font_id: str
    colors: list[Hex] = Field(min_length=1, max_length=60)
    any_color: bool
    default_cap_mm: float = Field(gt=0, le=1000)
    min_dpi: int = Field(ge=36, le=1200)
    low_dpi: int = Field(ge=36, le=1200)
    min_cap_mm: float = Field(gt=0, le=1000)
    join_mm: float = Field(ge=0, le=1000)
    files: FileRules


def _pictures(x: Any) -> None:
    """Every address in the design is a file of ours."""
    if isinstance(x, list):
        for v in x:
            _pictures(v)
    elif isinstance(x, dict):
        for key, v in x.items():
            if key in ("url", "cutUrl") and v is not None and not own_file(v) and not (isinstance(v, str) and OWN_PICTURE.fullmatch(v)):
                raise ValueError("Not a file of ours")
            _pictures(v)


class DesignInput(Camel):
    """The objects are kept as they came: the editor is the only one who reads them now."""

    sides: dict[Side, list[Json]]
    edges: Optional[Json] = None

    @model_validator(mode="after")
    def _sane(self) -> "DesignInput":
        if sum(len(v) for v in self.sides.values()) > 1000:
            raise ValueError("Too many objects")
        try:
            size = len(json.dumps([self.sides, self.edges], allow_nan=False, ensure_ascii=False))
        except (ValueError, RecursionError):
            raise ValueError("Not a JSON")
        if size > DESIGN_BYTES:
            raise ValueError("Too long")
        if any(o.get("type") not in ("image", "text", "frame") or not isinstance(o.get("id"), str) for v in self.sides.values() for o in v):
            raise ValueError("Not an object of a design")
        _pictures(self.sides)
        return self


class RunInput(Camel):
    file_id: uuid.UUID
    values: dict[str, Optional[Union[bool, int, float, str]]] = {}


# ---------------------------------------------------------------- «Лекала»

Mark = Literal[
    "tip", "N", "ci", "co", "ib", "ob", "bt",
    "S", "K1", "K2", "cs1", "cs2", "ce1", "ce2", "st", "su",
    "a1", "a2", "a3", "P1", "P", "b1", "b2", "b3", "b4", "h1", "H", "hs", "hb",
    "c1", "c2", "c3", "c4", "n1", "n2",
]
Number = Annotated[float, Field(allow_inf_nan=False)]
Point = tuple[Number, Number]
ShirtSide = Literal["front", "back"]


class GarmentSize(Camel):
    size: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    width: Number
    length: Number
    shoulder: Number
    neck_width: Number
    neck_depth: Number
    sleeve_length: Number
    sleeve_width: Number
    waist: Optional[Number] = None
    hem: Optional[Number] = None


class GarmentPhoto(Camel):
    url: str
    name: Name
    px_w: int = Field(gt=0, le=20_000)
    px_h: int = Field(gt=0, le=20_000)
    size: Name
    marks: dict[Mark, Point]
    placed: Optional[dict[Mark, Literal["hand", "file"]]] = None
    label: Optional[tuple[Number, Number, Number, Number]] = None

    @field_validator("url")
    @classmethod
    def _ours(cls, v: str) -> str:
        if not own_file(v):
            raise ValueError("Not a file of ours")
        return v

    @model_validator(mode="after")
    def _whole(self) -> "GarmentPhoto":
        # the scale comes from the distance between these two
        if set(self.marks) != set(get_args(Mark)) or self.marks["ob"][0] <= self.marks["b1"][0]:
            raise ValueError("Wrong marks")
        return self


class GarmentInput(Camel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""
    group_id: Annotated[str, StringConstraints(max_length=64)] = ""
    attributes: dict[Name, Name] = Field(default={}, max_length=50)
    neck: Literal["round", "v"]
    fit: Literal["straight", "waist"]
    sizes: list[GarmentSize] = Field(max_length=100)
    photos: Optional[dict[ShirtSide, GarmentPhoto]] = None
    points: Optional[dict[ShirtSide, dict[Mark, Point]]] = None


class GarmentOut(GarmentInput):
    id: uuid.UUID
    updated_at: datetime
    updated_by: str


class GarmentImportItem(Camel):
    id: Optional[uuid.UUID] = None
    template: GarmentInput


class GarmentImport(Camel):
    items: list[GarmentImportItem] = Field(min_length=1, max_length=500)
