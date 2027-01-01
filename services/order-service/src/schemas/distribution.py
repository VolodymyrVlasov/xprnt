"""Contract of «Фінанси» → «Розподіл коштів» (admin-v2 features/distribution/types.ts). Money is in hryvnias."""
from datetime import date, datetime
from typing import Annotated, Any, Literal, Optional

from pydantic import Field, StringConstraints, model_validator

from src.schemas.staff import Camel

Id = Annotated[str, StringConstraints(min_length=1, max_length=64)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
Sum = Annotated[float, Field(ge=0, le=100_000_000, allow_inf_nan=False)]
Count = Annotated[int, Field(ge=0, le=10_000)]
Category = Literal["salary", "tax", "rent", "loan", "purchase", "reserve_topup", "other"]


def unique(ids: list[str]) -> None:
    if len(set(ids)) != len(ids):
        raise ValueError("ids repeat")


class Account(Camel):
    id: Id
    name: Name
    in_total: bool
    is_reserve: bool


class PartnerName(Camel):
    id: Id
    name: Name
    share: float = Field(ge=0, le=100, allow_inf_nan=False)


class Partner(PartnerName):
    accounts: Annotated[list[Account], Field(max_length=30)]


class Payee(Camel):
    id: Id
    name: Name
    type: Literal["employee", "counterparty", "tax", "bank"]
    payer_id: Optional[Id]


class FinanceSetup(Camel):
    partners: Annotated[list[Partner], Field(max_length=10)] = []
    payees: Annotated[list[Payee], Field(max_length=200)] = []
    step: float = Field(500, ge=1, le=1_000_000, allow_inf_nan=False)
    default_payer_id: Optional[Id] = None
    chat_id: Annotated[str, StringConstraints(pattern=r"^(-?\d{1,20})?$")] = ""

    @model_validator(mode="after")
    def _ids(self):
        unique([p.id for p in self.partners])
        unique([a.id for p in self.partners for a in p.accounts])
        unique([p.id for p in self.payees])
        return self


class Loan(Camel):
    n: Count
    total: Optional[Count]
    principal: Optional[Sum]
    remaining: Optional[Sum]


class Payment(Camel):
    id: Id
    title: Name
    amount: Sum
    category: Category
    payee_id: Optional[Id]
    payer_id: Optional[Id]
    account_id: Optional[Id]
    target_account_id: Optional[Id]
    paid: bool
    loan: Optional[Loan]
    note: Note
    obligation_id: Optional[Id]
    due: Optional[date]


class Payout(Camel):
    partner_id: Id
    mode: Literal["auto", "fixed"]
    amount: Sum


class Remainder(Camel):
    kind: Literal["keep", "loan", "reserve"]
    payment_id: Optional[Id]
    label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]


class SnapshotAccount(Account):
    partner_id: Id
    balance: Optional[Sum]


class DistributionInput(Camel):
    date: date
    partners: Annotated[list[PartnerName], Field(max_length=10)]
    accounts: Annotated[list[SnapshotAccount], Field(max_length=100)]
    payments: Annotated[list[Payment], Field(max_length=300)]
    payouts: Annotated[list[Payout], Field(max_length=10)]
    step: float = Field(ge=1, le=1_000_000, allow_inf_nan=False)
    default_payer_id: Optional[Id]
    remainder: Remainder

    @model_validator(mode="after")
    def _ids(self):
        partners = {p.id for p in self.partners}
        for ids in ([p.id for p in self.partners], [a.id for a in self.accounts], [p.id for p in self.payments], [p.partner_id for p in self.payouts]):
            unique(ids)
        if not {a.partner_id for a in self.accounts} | {p.partner_id for p in self.payouts} <= partners:
            raise ValueError("unknown partner")
        return self


class SaveInput(Camel):
    # 0 — a new one; otherwise the version the person has opened
    version: int = Field(ge=0)
    input: DistributionInput


class DistributionOut(Camel):
    id: str
    version: int
    input: dict[str, Any]
    result: dict[str, Any]
    author: str
    updated_at: datetime
    sent_at: Optional[datetime]


class RowTransfer(Camel):
    from_: str = Field(alias="from")
    to: str
    amount: float


class DistributionRow(Camel):
    id: str
    date: date
    total: float
    payments: float
    payouts: float
    rest: float
    transfers: list[RowTransfer]
    author: str
    sent_at: Optional[datetime]


class DistributionPage(Camel):
    total: int
    items: list[DistributionRow]
    next_cursor: Optional[str] = Field(alias="next_cursor")


class SendInput(Camel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=12_000)]


class Goal(Camel):
    kind: Literal["none", "debt", "save"]
    sum: Optional[Sum]
    done: Sum
    count: Optional[Count]
    made: Count


class ObligationInput(Camel):
    title: Name
    category: Category
    payee_id: Optional[Id]
    payer_id: Optional[Id]
    account_id: Optional[Id]
    target_account_id: Optional[Id]
    amount: Sum
    period: Literal["once", "week", "two_weeks", "month", "quarter"]
    start: date
    goal: Goal
    can_skip: bool
    can_reduce: bool
    active: bool
    note: Note


class LastPayment(Camel):
    date: date
    due: date
    amount: float
    loan: Optional[Loan]
    remaining: Optional[float]


class Obligation(ObligationInput):
    id: str
    last: Optional[LastPayment]


class Group(Camel):
    id: str
    name: str


class FinanceChats(Camel):
    connected: bool
    groups: list[Group]
