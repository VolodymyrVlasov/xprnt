"""«Договори» and the public offer: what admin-v2 sends (features/contracts/types.ts). The answers are of the same types."""
import uuid
from datetime import date
from typing import Annotated, Any, Literal, Optional, Union

from pydantic import Field, StringConstraints

from src.schemas.staff import Camel, Text

Clause = Annotated[str, StringConstraints(max_length=10_000)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
# «» — not chosen yet: the rules say it in words
Day = Union[date, Literal[""]]


class PayTerms(Camel):
    kind: Literal["prepay", "deferral", "period", "sum", "parts"]
    days: int
    every: Literal["month", "twoWeeks"]
    amount: float = Field(le=100_000_000, allow_inf_nan=False)
    advance: int


class Terms(Camel):
    pay: PayTerms
    limit: float = Field(le=100_000_000, allow_inf_nan=False)
    until: Day

    def values(self) -> dict[str, Any]:
        return self.model_dump(mode="json", by_alias=True)


class Section(Camel):
    id: Annotated[str, StringConstraints(max_length=64)]
    title: Annotated[str, StringConstraints(max_length=500)]
    clauses: list[Clause] = Field(max_length=200)


Sections = Annotated[list[Section], Field(max_length=100)]


class ContractDraft(Camel):
    buyer_id: Union[uuid.UUID, Literal[""]]
    seller_id: Union[uuid.UUID, Literal[""]]
    template_id: Annotated[str, StringConstraints(max_length=36)]
    terms: Terms
    prolong: bool


class ContractPatch(Camel):
    """Only what is sent changes."""

    buyer_id: Optional[uuid.UUID] = None
    seller_id: Optional[uuid.UUID] = None
    template_id: Optional[Annotated[str, StringConstraints(max_length=36)]] = None
    terms: Optional[Terms] = None
    prolong: Optional[bool] = None
    number: Optional[Annotated[str, StringConstraints(max_length=32)]] = None
    date: Optional[Day] = None
    signer: Optional[Name] = None
    # null — the text of the template again
    sections: Optional[Sections] = None


class FileRef(Camel):
    id: uuid.UUID


class DocumentRef(Camel):
    """The contract itself or one of its addenda."""

    addendum_id: Optional[uuid.UUID] = None


class SendContract(DocumentRef):
    channel: Literal["edo", "email", "paper"]
    email: Optional[Text] = None


class SignContract(DocumentRef):
    date: Day
    file: Optional[FileRef] = None


class AddendumInput(Camel):
    from_: Day = Field(alias="from")
    terms: Terms


class EndInput(Camel):
    date: Day
    reason: Literal["expired", "agreed", "debt", "new"]


class SectionsInput(Camel):
    sections: Sections


class TemplateCopy(Camel):
    name: Name


class Defaults(Camel):
    pay: PayTerms
    limit: float = Field(le=100_000_000, allow_inf_nan=False)
    prolong: bool


class ContractSettings(Camel):
    offer_sellers: list[uuid.UUID]
    site: Text
    email: Text
    consent: bool
    defaults: Defaults
    remind_days: int


class PublishInput(Camel):
    from_: Day = Field(alias="from")
    reviewed_by: Name
    reviewed: bool
