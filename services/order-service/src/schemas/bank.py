"""Contract of «Банк» of admin-v2 (features/money/types.ts), camelCase."""
import uuid
from datetime import date, datetime
from typing import Annotated, Any, Literal, Optional, Union

from pydantic import Field, StringConstraints

from src.schemas.money import BankId, Key
from src.schemas.order import Method, Moment, Money, Posting, Status
from src.schemas.staff import Camel, Text

State = Literal["new", "done", "over", "payout", "expense", "refund"]
# the id of an order or the number of a super-order
TargetId = Union[uuid.UUID, str]
Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)]


class Allocation(Camel):
    target: Literal["order", "merged"] = "order"
    id: TargetId
    number: str
    amount: float
    payment_id: uuid.UUID
    posting: Posting


class PreparedRefund(Camel):
    amount: float
    iban: str
    purpose: str
    reason: str
    posting: Posting


class Hint(Camel):
    target: Literal["order", "merged"] = "order"
    id: TargetId
    number: str
    due: float
    why: str


class Target(Camel):
    target: Literal["order", "merged"] = "order"
    id: TargetId
    number: str
    client: str
    created_at: datetime
    due: float
    same: bool


class PayoutRow(Camel):
    service: Literal["liqpay", "monopay"]
    day: date
    count: int
    gross: float
    fee: float
    gap: float


class PayoutPayment(Camel):
    id: uuid.UUID
    number: str
    order_number: str
    client: str
    method: Method
    at: datetime
    amount: float
    fee: float


class Payout(PayoutRow):
    payments: list[PayoutPayment]


class OperationBase(Camel):
    id: uuid.UUID
    external_id: str
    company_id: uuid.UUID
    company_name: str
    bank: BankId
    account: str
    document_no: str
    at: datetime
    party: str
    party_code: Optional[str]
    purpose: str
    # hryvnia; for an account in a currency `foreign_amount` is what has come
    amount: float
    currency: str = "UAH"
    foreign_amount: Optional[float] = None
    kind: Literal["income", "payout", "expense", "refund"]
    manual: Optional[Posting]
    allocations: list[Allocation]
    refunds: list[PreparedRefund]
    state: State
    left: float
    hint: Optional[Hint]


class OperationRow(OperationBase):
    payout: Optional[PayoutRow]


class AllocationView(Camel):
    allocation: Allocation
    contact: str
    # a super-order has no state of its own
    status: Optional[Status] = None
    total: float


class OperationView(OperationBase):
    payout: Optional[Payout]
    targets: list[AllocationView]


class OperationPage(Camel):
    items: list[OperationRow]
    total: int
    next_cursor: Optional[str] = Field(default=None, alias="next_cursor")


class BankAccount(Camel):
    id: str
    company_id: uuid.UUID
    company: str
    bank: BankId
    account: str
    sums: Optional[dict[str, Any]] = None


class AllocateItem(Camel):
    id: str
    amount: Money


class AllocateInput(Camel):
    items: list[AllocateItem] = Field(max_length=100)


class ReasonInput(Camel):
    reason: Text = ""


class RefundInput(Camel):
    amount: Money
    iban: Short = ""
    purpose: Annotated[str, StringConstraints(strip_whitespace=True, max_length=420)] = ""
    reason: Text = ""


class IncomeInput(Camel):
    key: Optional[Key] = None
    company_id: uuid.UUID
    service: BankId
    target_id: str
    amount: Money
    at: Moment
    document_no: Short
    party: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""


class SyncResult(Camel):
    added: int = 0
    allocated: int = 0
    confirmed: int = 0
