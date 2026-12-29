"""Contract of «Курси валют» and «Довідники» of admin-v2 (features/settings/types.ts)."""
from datetime import date, datetime
from typing import Annotated, Literal, Optional

from pydantic import Field, StringConstraints

from src.schemas.staff import Camel, Text


class Rates(Camel):
    EUR: float = Field(alias="EUR", gt=0, lt=1000, allow_inf_nan=False)
    USD: float = Field(alias="USD", gt=0, lt=1000, allow_inf_nan=False)


class RateRule(Camel):
    mode: Literal["manual", "daily"]
    reserve_pct: float = Field(ge=0, le=50, allow_inf_nan=False)


class RatesInput(RateRule):
    rates: Rates


class NbuRates(Camel):
    date: date
    rates: Rates


class RatesChange(Camel):
    at: datetime
    rates: Rates
    author: str


class RatesState(RatesInput):
    # not known until the National Bank has answered for the first time
    nbu: Optional[NbuRates]
    history: list[RatesChange]


class RatesPreview(Camel):
    items: int
    items_total: int
    options: int
    options_total: int


class DictionaryRow(Camel):
    id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    name: Text
    used: int = 0


Rows = Annotated[list[DictionaryRow], Field(max_length=1000)]


class Dictionaries(Camel):
    suppliers: Rows
    cancel_reasons: Rows
    back_reasons: Rows
    reprint_reasons: Rows
    refund_reasons: Rows
