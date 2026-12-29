"""Contract of «Друк», «Повідомлення», «Знижки» of admin-v2 (features/settings/types.ts)."""
from typing import Annotated, Literal, Optional

from pydantic import Field, StringConstraints

from src.schemas.staff import HHMM, Camel, Text

Paper = Literal["a4", "label60x40", "label80x80", "label100x100", "roll58"]
FormKey = Literal["invoice", "waybill", "ttn", "reconciliation", "label", "marking100", "receipt"]
Event = Literal["accepted", "paid", "readyPickup", "readyDelivery", "shipped", "canceled"]


class Printer(Camel):
    id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    name: Text
    papers: list[Paper]


class FormPrint(Camel):
    printer_id: Optional[str]
    copies: int
    auto: bool


class PrintInput(Camel):
    printers: Annotated[list[Printer], Field(max_length=100)]
    forms: dict[FormKey, FormPrint]


class PrintSettings(PrintInput):
    branch_id: str
    # the print agent on the computer: there is none yet
    agent: bool


class Template(Camel):
    event: Event
    mode: Literal["auto", "manual", "off"]
    text: Annotated[str, StringConstraints(max_length=4000)]


class MessageSettings(Camel):
    templates: list[Template]
    first: Literal["last", "email", "sms"]
    spare: Literal["email", "sms"]
    from_: HHMM = Field(alias="from")
    till: HHMM


class DiscountSettings(Camel):
    manager_item_pct: float = Field(ge=0, le=100, allow_inf_nan=False)
    manager_order_pct: float = Field(ge=0, le=100, allow_inf_nan=False)
