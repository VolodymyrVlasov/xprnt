"""«Зведені замовлення»: what admin-v2 sends (features/merged/types.ts). The answers are of the same types."""
import uuid
from datetime import date
from typing import Annotated, Literal, Optional, Union

from pydantic import Field

from src.schemas.money import Key
from src.schemas.order import Money
from src.schemas.staff import Camel, Text


class Manual(Camel):
    kind: Literal["manual"]


class ByPeriod(Camel):
    kind: Literal["period"]
    every: Literal["month", "twoWeeks"]


class BySum(Camel):
    kind: Literal["sum"]
    amount: float = Field(le=100_000_000, allow_inf_nan=False)


Rule = Annotated[Union[Manual, ByPeriod, BySum], Field(discriminator="kind")]
Channel = Literal["email", "edo", "telegram"]
Ids = Annotated[list[uuid.UUID], Field(max_length=500)]


class MergedInput(Camel):
    payer_id: uuid.UUID
    title: Optional[Text] = None
    manager_name: Text = ""
    rule: Optional[Rule] = None
    order_ids: Ids


class MergedPatch(Camel):
    title: Optional[Text] = None
    manager_name: Optional[Text] = None
    rule: Optional[Rule] = None


class OrderIds(Camel):
    order_ids: Ids


class InvoiceInput(Camel):
    company_id: uuid.UUID
    date: date
    due_date: date
    channels: list[Channel] = Field(default=[], max_length=3)


class MergedPaymentInput(Camel):
    # of the form: sent twice, it makes one payment
    key: Optional[Key] = None
    method: Literal["bank", "cash", "card"]
    amount: Money
    date: date
