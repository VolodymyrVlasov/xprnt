"""Contract of «Замовлення» of admin-v2: orders are snake_case (types/index.ts, types/orderDoc.ts), what is inside an
item, the money and the printed forms are camelCase (components/order/types.ts, features/money, features/print-forms)."""
import uuid
from datetime import date, datetime, timezone
from typing import Annotated, Any, Literal, Optional

from pydantic import AfterValidator, AwareDatetime, BaseModel, Field, StringConstraints

from src.schemas.staff import Camel, Text
from src.schemas.stock import WriteOffTake

Status = Literal[
    "calculation", "remind", "pending", "paid", "execution", "printing", "printed", "postprint", "done",
    "waiting_delivery", "shipped", "successful", "canceled", "returned",
]
Method = Literal["cash", "card", "liqpay", "monopay", "bank"]
Channel = Literal["site", "telegram", "viber", "email", "offline"]
Long = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Money = Annotated[float, Field(ge=0, le=99_999_999, allow_inf_nan=False), AfterValidator(lambda x: round(x, 2))]
Moment = Annotated[AwareDatetime, AfterValidator(lambda at: at.astimezone(timezone.utc))]


# ---------------------------------------------------------------- items

class Item(Camel):
    id: Optional[str] = None
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    params: Long = ""
    qty: int = Field(ge=1, le=100_000_000)
    unit: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=16)] = "шт"
    price: Money
    discount: Money = 0
    layout_ok: bool = False
    preflight_ok: bool = False
    impose_ok: bool = False
    materials: list[dict[str, Any]] = Field(default=[], max_length=200)
    consumption: list[dict[str, Any]] = Field(default=[], max_length=200)
    files: dict[str, Any] = {}
    minutes: int = Field(default=0, ge=0)
    work: Optional[dict[str, Any]] = None
    product_id: Optional[Annotated[str, StringConstraints(max_length=64)]] = None
    config: Optional[dict[str, Any]] = None


class ItemOut(Item):
    id: str
    ready: bool
    on_sheets: bool = False


class ItemsInput(BaseModel):
    items: list[Item] = Field(min_length=1, max_length=100)


class ReadyInput(BaseModel):
    ready: bool


# ---------------------------------------------------------------- order

class DeliveryInput(BaseModel):
    type: Literal["np", "pickup", "taxi"]
    city: Optional[Text] = None
    point: Optional[Text] = None


class Delivery(DeliveryInput):
    ttn: Optional[str] = None
    # the number is typed by hand: the ТТН was made in the cabinet of Nova Poshta
    manual: Optional[bool] = None


class OrderInput(BaseModel):
    contact_id: uuid.UUID
    payer_company_id: Optional[uuid.UUID] = None
    payment_method: Method
    organization_id: Optional[uuid.UUID] = None
    delivery: DeliveryInput
    deadline: Optional[Moment] = None
    deadline_has_time: bool = True
    channel: Channel
    urgent: bool = False
    as_quote: bool = False
    # of the whole order; the lines have their own
    discount: Money = 0
    items: list[Item] = Field(max_length=100)
    # made from an old order of BAF
    baf_order_id: Optional[uuid.UUID] = None
    branch_id: Optional[uuid.UUID] = None
    production_branch_id: Optional[uuid.UUID] = None


class RequisitesInput(BaseModel):
    """Only what is sent is changed."""

    payment_method: Optional[Method] = None
    organization_id: Optional[uuid.UUID] = None
    finish_at: Optional[Moment] = None
    channel: Optional[Channel] = None
    is_urgent: Optional[bool] = None
    contact_id: Optional[uuid.UUID] = None
    payer_company_id: Optional[uuid.UUID] = None
    delivery: Optional[DeliveryInput] = None
    branch_id: Optional[uuid.UUID] = None
    production_branch_id: Optional[uuid.UUID] = None


class StatusInput(BaseModel):
    status: Status
    reason: Text = ""
    comment: Long = ""
    # what the canceled order has already used: camelCase as everything of «Склад»
    write_off: Optional[list[WriteOffTake]] = Field(None, alias="writeOff", max_length=500)


class BulkStatusInput(BaseModel):
    ids: list[uuid.UUID] = Field(max_length=500)
    status: Status


class BulkStatusResult(BaseModel):
    # numbers of the orders
    changed: list[str]
    skipped: list[str]


class Reprint(BaseModel):
    number: str
    reason: str
    responsible: str
    # what the loss has cost; 0 — not known until the calculation gives the cost
    loss: float = 0


class OrderBaf(BaseModel):
    """Types/index.ts OrderBaf: the old order it was made from."""

    id: str
    number: str
    method: Optional[str] = None
    paid: float = 0
    discount: float = 0


class OrderOut(BaseModel):
    baf: Optional[OrderBaf] = None
    id: uuid.UUID
    order_number_id: int
    source: Literal["W", "O"]
    number: str
    customer_id: Optional[uuid.UUID]
    customer_name: str
    contact_id: Optional[uuid.UUID]
    contact_name: str
    payer_company_id: Optional[uuid.UUID]
    company_id: uuid.UUID
    seller_id: uuid.UUID
    branch_id: uuid.UUID
    production_branch_id: uuid.UUID
    manager_id: Optional[uuid.UUID]
    manager_name: Optional[str]
    # who works on it, by the plan of the workshop
    executor_ids: list[str] = []
    executor_names: list[str] = []
    status: Status
    payment_status: Literal["pending", "paid", "failed", "refunded"]
    payment_method: Optional[Method]
    total_price: str
    currency: str = "UAH"
    channel: Channel
    summary: str
    delivery: Delivery
    finish_at: Optional[datetime]
    deadline_has_time: bool
    created_at: datetime
    ready_at: Optional[datetime]
    done_at: Optional[datetime]
    canceled_from: Optional[Status]
    auto_started: bool
    is_urgent: bool
    is_reprint: bool
    reprint_of: Optional[Reprint]
    vchasno: bool
    preflight_warning: Optional[str] = None
    super_order_id: Optional[str] = None
    cart_id: str = ""
    payment_id: None = None
    delivery_id: None = None


class OrderPage(BaseModel):
    total: int
    items: list[OrderOut]
    next_cursor: Optional[str] = None
    # accepted orders of the branches without any filter
    all_total: Optional[int] = None


class Facets(BaseModel):
    status: dict[str, int]
    total: int


class Transition(BaseModel):
    status: Status
    allowed: list[uuid.UUID]


class Participant(BaseModel):
    id: uuid.UUID
    role: Literal["client", "manager", "exec"]
    name: str
    sub: str


# ---------------------------------------------------------------- document

class CommentFile(BaseModel):
    name: Annotated[str, StringConstraints(min_length=1, max_length=300)]
    size: int = Field(ge=0)
    # id of a stored file; `url` is made by the server
    id: Optional[uuid.UUID] = None


class CommentInput(BaseModel):
    text: Long = ""
    file: Optional[CommentFile] = None


class CommentsInput(BaseModel):
    order_ids: list[uuid.UUID] = Field(max_length=500)
    text: Long
    notify: bool = False


class SendInput(BaseModel):
    channel: Literal["telegram", "whatsapp", "viber", "instagram", "email", "sms"]
    text: Annotated[str, StringConstraints(max_length=10_000)]
    # the check of the form by the AI: there is none on the server yet
    force: bool = False


class OutboxInput(BaseModel):
    ids: list[uuid.UUID] = Field(max_length=500)
    action: Literal["cancel", "pause", "send"]


class Comment(BaseModel):
    id: uuid.UUID
    order_id: uuid.UUID
    author: str
    role: str
    text: str
    file: Optional[dict[str, Any]] = None
    created_at: datetime
    system: bool


class Client(BaseModel):
    contact_id: Optional[uuid.UUID]
    payer_company_id: Optional[uuid.UUID]


class StartBlock(Camel):
    """Why an unpaid order does not start; `admin_may` — the admin lets it go all the same."""

    text: str
    admin_may: bool


class OrderDoc(OrderOut):
    items: list[ItemOut]
    comments: list[Comment]
    client: Client
    # the terms of a contract let the buyer pay later or in parts
    on_contract: bool
    start_block: Optional[StartBlock]
    # why it is not ready to be printed: preflight, imposition
    print_block: Optional[StartBlock] = None
    # OrderMergedInfo of admin-v2 features/merged/types.ts
    merged: Optional[dict[str, Any]]
    view_only: bool


class RepeatInput(BaseModel):
    with_changes: bool = False


class ReprintItem(BaseModel):
    id: uuid.UUID
    qty: int = Field(ge=1)


class ReprintInput(BaseModel):
    items: list[ReprintItem] = Field(max_length=100)
    reason: Text
    responsible: Text
    comment: Long = ""


class Event(BaseModel):
    id: str
    at: datetime
    author: str
    role: str
    group: str
    text: str
    from_: Optional[Status] = Field(default=None, serialization_alias="from")
    to: Optional[Status] = None
    old: Optional[str] = None
    new: Optional[str] = None
    skipped: Optional[list[Status]] = None
    link: Optional[str] = None
    system: Optional[bool] = None


class History(BaseModel):
    number: str
    origin: dict[str, Any]
    finish: dict[str, Any]
    duration_min: int
    events: list[Event]


class RelatedDoc(BaseModel):
    id: str
    type: Literal["baf", "merged", "payment", "refund", "fiscal", "fiscal_return", "ttn", "repeat", "reprint"]
    number: str
    datetime: datetime
    amount: Optional[float]
    state: str
    source: str
    url: str
    note: Optional[str] = None
    canceled: Optional[bool] = None
    children: list["RelatedDoc"] = []


class Related(BaseModel):
    number: str
    summary: dict[str, float]
    tree: list[RelatedDoc]


# ---------------------------------------------------------------- journal of a person

class OrderTab(BaseModel):
    id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    name: str
    statuses: list[Status]
    show_count: bool = True
    order: int = 0


class Column(BaseModel):
    id: Literal["payment", "number", "client", "sum", "status", "branch", "delivery", "deadline", "manager", "executor", "channel"]
    visible: bool
    order: int


class TableSettings(BaseModel):
    columns: list[Column] = Field(min_length=1, max_length=20)


# ---------------------------------------------------------------- money

class PaymentInput(Camel):
    key: Optional[Annotated[str, StringConstraints(min_length=1, max_length=64)]] = None
    method: Method
    amount: Money
    at: Optional[Moment] = None
    external_id: Optional[Annotated[str, StringConstraints(strip_whitespace=True, max_length=128)]] = None
    reason: Text = ""
    # a receipt at once, and whether the client gets it; None — as the rules say
    receipt: bool = False
    send: Optional[bool] = None


class CancelInput(Camel):
    reason: Text


class Posting(Camel):
    author: str
    manual: bool
    at: datetime
    reason: Optional[str] = None


class Refund(Camel):
    id: uuid.UUID
    number: str
    amount: float
    posting: Posting


class Payment(Camel):
    id: uuid.UUID
    number: str
    order_id: uuid.UUID
    company_id: uuid.UUID
    method: Method
    amount: float
    at: datetime
    external_id: Optional[str]
    operation_id: Optional[uuid.UUID] = None
    posting: Posting
    confirmed_at: Optional[datetime] = None
    canceled: Optional[Posting]
    refunds: list[Refund] = []


class ServiceError(Camel):
    code: Optional[int] = None
    text: str


class ReturnedLine(Camel):
    item_id: str
    name: str
    # 0 — not pieces but the materials not used on a started item
    quantity: int
    sum: float
    materials: Optional[bool] = None


class Receipt(Camel):
    id: uuid.UUID
    tag: str
    number: Optional[str]
    kind: Literal["sale", "return", "cashIn", "cashOut"]
    state: Literal["done", "error"]
    company_id: uuid.UUID
    branch_id: uuid.UUID
    shift_id: Optional[uuid.UUID]
    order_id: Optional[uuid.UUID]
    method: Method
    amount: float
    at: datetime
    posting: Posting
    outside: bool
    error: Optional[ServiceError]
    attempts: list[dict[str, Any]]
    source_id: Optional[uuid.UUID]
    returned: Optional[list[ReturnedLine]]
    comment: str
    sent_at: Optional[datetime]
    # a return of money paid in BAF: the number of the old order, the receipt of the sale is there
    baf: Optional[str] = None


class BafMoney(Camel):
    """Paid before the import from BAF: received, but not in «Каса», «Банк» and the income limit."""

    number: str
    paid: float
    refunded: float
    method: Method


class OrderMoney(Camel):

    order_id: uuid.UUID
    number: str
    client: str
    company_id: uuid.UUID
    company_name: str
    method: Optional[Method]
    ways: list[Method]
    on_contract: bool = False
    total: float
    received: float
    refunded: float = 0
    due: float
    fiscalized: float = 0
    missing: float = 0
    payments: list[Payment]
    receipts: list[Receipt] = []
    baf: Optional[BafMoney] = None


class PaymentResult(Camel):
    money: OrderMoney
    found: bool = False
    receipt: Optional[Receipt] = None


# ---------------------------------------------------------------- printed forms

FormKind = Literal["invoice", "waybill", "ttn", "label", "receipt"]


class IssuedInput(Camel):
    kind: FormKind
    # number of the order or of the super-order
    ref: str
    number: Annotated[str, StringConstraints(strip_whitespace=True, max_length=32)]
    date: date
    company_id: uuid.UUID


class DocRow(Camel):
    kind: Literal["invoice", "waybill"]
    number: str
    date: Optional[date]
    made: Optional[dict[str, Any]]
    # Вчасно.ЕДО is not connected yet
    sent: None = None
    changed: bool
    edo: bool = False
