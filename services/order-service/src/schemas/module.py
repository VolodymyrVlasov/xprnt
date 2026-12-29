"""Contract of «Модулі» of admin-v2 (features/modules/contract.ts, types.ts) and of a program for files."""
from typing import Annotated, Any, Literal, Optional, Union

from pydantic import Field, StringConstraints, model_validator

from src.schemas.staff import Camel, Text

AiFeature = Literal["draft", "summary", "order", "check", "requisites", "flags", "invoices", "help"]
AiTopic = Literal["status", "ttn", "hours", "layout"]
Word = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class Switch(Camel):
    enabled: bool


class KeyInput(Camel):
    key: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]
    name: Text = ""
    company_id: str = ""


class CheckResult(Camel):
    ok: bool
    text: str


class AiAuto(Camel):
    on: bool
    minutes: int
    topics: dict[AiTopic, bool]


class AiSettings(Camel):
    features: dict[AiFeature, bool]
    auto: AiAuto
    tone: Annotated[str, StringConstraints(max_length=4000)]
    model: Literal["haiku", "local"]
    server: Text


class NumberParam(Camel):
    key: Word
    label: Word
    type: Literal["number"]
    unit: Annotated[str, StringConstraints(max_length=16)]
    min: float = Field(allow_inf_nan=False)
    max: float = Field(allow_inf_nan=False)
    default: float

    def fits(self, v: Any) -> bool:
        return isinstance(v, (int, float)) and not isinstance(v, bool) and self.min <= v <= self.max


class Option(Camel):
    value: Word
    label: Word


class SelectParam(Camel):
    key: Word
    label: Word
    type: Literal["select"]
    options: Annotated[list[Option], Field(min_length=1, max_length=100)]
    default: str

    def fits(self, v: Any) -> bool:
        return any(o.value == v for o in self.options)


class SwitchParam(Camel):
    key: Word
    label: Word
    type: Literal["switch"]
    default: bool

    def fits(self, v: Any) -> bool:
        return isinstance(v, bool)


class ColorParam(Camel):
    key: Word
    label: Word
    type: Literal["color"]
    default: str

    def fits(self, v: Any) -> bool:
        return isinstance(v, str) and len(v) <= 32


Param = Annotated[Union[NumberParam, SelectParam, SwitchParam, ColorParam], Field(discriminator="type")]


class Manifest(Camel):
    """What a program answers about itself: GET {address}/manifest."""

    name: Word
    version: Annotated[str, StringConstraints(max_length=32)]
    place: Literal["image", "preflight", "imposition", "roll"]
    params: Annotated[list[Param], Field(max_length=100)] = []

    @model_validator(mode="after")
    def _sane(self) -> "Manifest":
        keys = [p.key for p in self.params]
        if len(set(keys)) != len(keys) or not all(p.fits(p.default) for p in self.params):
            raise ValueError("Wrong parameters")
        return self


class ProgramInput(Camel):
    url: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
    key: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] = ""


class ProgramValues(Camel):
    values: dict[str, Optional[Union[bool, int, float, str]]]
