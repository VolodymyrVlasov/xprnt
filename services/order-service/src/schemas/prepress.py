"""What «Префлайт» and «Імпозинг» send."""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class TechInput(BaseModel):
    """`Tech` of admin-v2 features/constructor/types.ts."""

    model_config = ConfigDict(extra="allow", allow_inf_nan=False)

    bleedMm: float = Field(ge=0)
    safeMm: float = Field(ge=0)
    sizeToleranceMm: float = Field(ge=0)
    minDpi: int = Field(ge=1)
    tacMax: int = Field(ge=1)
    colorModels: list[Literal["cmyk", "rgbToCmyk", "spot"]]
    formats: list[Literal["pdf", "tiff", "jpg", "png"]]


class ApproveInput(BaseModel):
    reason: str = Field("", max_length=300)


class ParamsInput(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    sheetId: str = Field(max_length=16)
    gapMm: float = Field(ge=0, le=100)
    turn: Literal["auto", "straight", "turned"]
    overs: int = Field(ge=0, le=100_000)
