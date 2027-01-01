"""Contract of «Каса» of admin-v2 (features/money/types.ts, features/pos/types.ts), camelCase."""
import uuid
from datetime import date, datetime
from typing import Annotated, Any, Literal, Optional

from pydantic import Field, StringConstraints

from src.schemas.order import Long, Method, Moment, Money, OrderMoney, Payment, Receipt, Status
from src.schemas.staff import HHMM, Camel, Text

Key = Annotated[str, StringConstraints(min_length=1, max_length=64)]
ServiceId = Literal["prro", "liqpay", "monopay", "privat", "mono"]
BankId = Literal["privat", "mono"]
FiscalNo = Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)]


class LinkInput(Camel):
    method: Literal["liqpay", "monopay"]


# ---------------------------------------------------------------- receipts

class SaleInput(Camel):
    key: Optional[Key] = None
    order_id: str
    method: Method
    amount: Money
    reason: Text = ""
    send: Optional[bool] = None


class OutsideInput(Camel):
    key: Optional[Key] = None
    order_id: str
    number: FiscalNo
    at: Moment
    reason: Text = ""


class CashInput(Camel):
    key: Optional[Key] = None
    kind: Literal["cashIn", "cashOut"]
    amount: Money
    comment: Text = ""


class ReturnItem(Camel):
    id: str
    quantity: int
    materials: Optional[Annotated[float, Field(allow_inf_nan=False)]] = None


class ReturnInput(Camel):
    key: Optional[Key] = None
    items: list[ReturnItem] = Field(max_length=100)
    reason: Text = ""
    comment: Long = ""


class ReceiptRow(Receipt):
    company_name: str
    branch_name: str
    order_number: Optional[str]
    client: Optional[str]


class ReceiptLine(Camel):
    name: str
    quantity: float
    price: float
    sum: float


class ReceiptView(ReceiptRow):
    register_name: str = Field(alias="register")
    shift_number: Optional[int]
    vat: Optional[float]
    lines: list[ReceiptLine]
    payment: Optional[Payment]
    payout: Optional[dict[str, Any]]
    source: Optional[dict[str, Any]]
    returns: list[dict[str, Any]]
    returnable: float


class ReceiptPage(Camel):
    items: list[ReceiptRow]
    total: int
    next_cursor: Optional[str] = Field(default=None, alias="next_cursor")
    facets: dict[str, dict[str, int]]


class ShiftView(Camel):
    id: uuid.UUID
    company_id: uuid.UUID
    branch_id: uuid.UUID
    company_name: str
    branch_name: str
    number: int
    opened_at: datetime
    closed: Optional[dict[str, Any]]
    count: int
    cash_in: float
    cash_out: float
    cash: float
    card: float
    returned: float
    drawer: float
    failed: int
    failed_sum: float


class ShiftPage(Camel):
    items: list[ShiftView]
    total: int
    next_cursor: Optional[str] = Field(default=None, alias="next_cursor")


class CompanyShift(Camel):
    company_id: uuid.UUID
    branch_id: uuid.UUID
    company_name: str
    branch_name: str
    register_name: str = Field(alias="register")
    drawer: float
    limit_left: Optional[float] = None
    shift: Optional[ShiftView]


# ---------------------------------------------------------------- «Каса» → «Оплата»

class PosRow(Camel):
    id: uuid.UUID
    number: str
    client: str
    amount: float


class PosPage(Camel):
    items: list[PosRow]
    total: int
    next_cursor: Optional[str] = Field(default=None, alias="next_cursor")


class PosOrder(Camel):
    money: OrderMoney
    status: Status
    phone: Optional[str]
    merged_number: Optional[str]
    items: list[dict[str, Any]]


# ---------------------------------------------------------------- connections

class MoneyRules(Camel):
    """The defaults are those of the panel."""

    receipt_after_liqpay: bool = True
    receipt_after_monopay: bool = True
    send_receipt: bool = True
    close_shift: bool = True
    close_at: HHMM = "23:50"
    allocate_by_number: bool = True
    notify_unknown: bool = True
    poll_minutes: int = 5


class ConnectionInput(Camel):
    key: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] = ""
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)] = ""
    test: bool = False
    account: Optional[BankId] = None
    # a bank: the chosen accounts, «IBAN:currency»; `name` stays for one hryvnia account typed by hand
    accounts: list[Annotated[str, StringConstraints(max_length=40)]] = Field(default_factory=list, max_length=20)
    from_: Optional[date] = Field(default=None, alias="from")
