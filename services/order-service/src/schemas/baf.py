"""Contract of the import from BAF: admin-v2 features/baf/types.ts, camelCase.

A strange value of one row must not stop thousands of good ones, so here are only the types: what cannot be written is
left out by services/baf_import.py with a reason.
"""
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal, Optional

from pydantic import BeforeValidator, Field, StringConstraints

from src.schemas.nomenclature import Description
from src.schemas.staff import Camel

# PostgreSQL keeps no zero character
Text = Annotated[str, BeforeValidator(lambda v: v.replace("\x00", "") if isinstance(v, str) else v), StringConstraints(strip_whitespace=True, max_length=20_000)]
Key = Annotated[str, StringConstraints(min_length=1, max_length=300)]
Number = Annotated[float, Field(allow_inf_nan=False)]
Method = Literal["cash", "card", "liqpay", "monopay", "bank"]


# ---------------------------------------------------------------- what is already here

class IndexContact(Camel):
    id: uuid.UUID
    name: str
    phones: list[str]
    emails: list[str]
    baf_codes: list[str]
    company_ids: list[uuid.UUID]


class IndexCompany(Camel):
    id: uuid.UUID
    name: str
    code: Optional[str]
    baf_codes: list[str]


class IndexItem(Camel):
    article: str = ""
    id: int
    name: str
    group_id: uuid.UUID
    baf_code: Optional[str]


class IndexGroup(Camel):
    id: uuid.UUID
    name: str
    unit: str


class IndexSupplier(Camel):
    id: str
    name: str


class BafIndex(Camel):
    contacts: list[IndexContact]
    companies: list[IndexCompany]
    items: list[IndexItem]
    groups: list[IndexGroup]
    suppliers: list[IndexSupplier]
    # «number|2026-12-22»
    orders: list[str]


# ---------------------------------------------------------------- what is written

class ContactPart(Camel):
    first: Text = ""
    last: Text = ""
    phones: list[Text] = Field(default=[], max_length=50)
    email: Text = ""


class CompanyPart(Camel):
    name: Text = ""
    full_name: Text = ""
    code: Text = ""
    iban: Text = ""
    address: Text = ""


class MergeTarget(Camel):
    by: Literal["contact", "company"]
    id: Optional[uuid.UUID] = None
    row: Optional[Key] = None


class ClientRow(Camel):
    key: Key
    baf_code: Text
    note: Text = ""
    contact: Optional[ContactPart] = None
    company: Optional[CompanyPart] = None
    merge: Optional[MergeTarget] = None
    duplicate_of: Optional[uuid.UUID] = None


class SupplierRow(Camel):
    key: Key
    name: Text


class ItemRow(Camel):
    key: Key
    baf_code: Text
    name: Text
    article: Text = ""
    short_name: Text = ""
    description: Description = ""
    supplier: Text = ""
    # empty when the position is already here
    group_id: str = ""
    carrier: Literal["sheet", "roll"]
    w: Number = 0
    h: Number = 0
    roll_width: Number = 0
    # ₴ in the unit of the group; 0 — not known
    cost: Number = 0
    # empty — the file says nothing about the stock
    stock: Optional[Number] = None
    roll_length_m: Number = 0


class BafLine(Camel):
    name: Text
    qty: Number = 0
    unit: Text = ""
    price: Number = 0
    sum: Number = 0


class OrderClient(Camel):
    row: Optional[Key] = None
    contact_id: Optional[uuid.UUID] = None
    company_id: Optional[uuid.UUID] = None


class OrderRow(Camel):
    key: Key
    number: Text
    # local, «2026-12-22T14:05»
    date: str
    client: OrderClient
    total: Number
    paid: Number = 0
    state: Text = ""
    payment: Text = ""
    method: Optional[Method] = None
    manager: Text = ""
    deadline: Optional[str] = None
    open: bool
    lines: list[BafLine] = Field(default=[], max_length=1000)


class ImportBody(Camel):
    # of the wizard: the same import sent twice is written once
    key: Annotated[str, StringConstraints(min_length=8, max_length=64)]
    files: list[Annotated[str, StringConstraints(max_length=300)]] = Field(default=[], max_length=50)
    clients: list[ClientRow] = Field(max_length=50_000)
    suppliers: list[SupplierRow] = Field(max_length=10_000)
    items: list[ItemRow] = Field(max_length=50_000)
    orders: list[OrderRow] = Field(max_length=100_000)


class Count(Camel):
    created: int = 0
    # really changed
    updated: int = 0
    # already the same
    same: int = 0
    skipped: int = 0


class Note(Camel):
    """What a person should see about a row before it is written."""

    # clients, suppliers, items, orders
    list_: str = Field(alias="list")
    code: str
    title: str
    # change — «було → стало», kept — entered by hand and stays, warning, skipped
    kind: Literal["change", "kept", "warning", "skipped"]
    text: str


class ImportResult(Camel):
    # empty in a preview
    id: Optional[uuid.UUID] = None
    clients: Count
    suppliers: Count
    items: Count
    orders: Count
    # how many notes of every kind there are; `notes` are the first of them
    totals: dict[str, int]
    notes: list[Note]
    # where the stock goes to, if there are several branches
    branch: Optional[str] = None


class ImportInfo(Camel):
    id: uuid.UUID
    at: datetime
    author: str
    files: list[str]
    clients: Count
    suppliers: Count
    items: Count
    orders: Count
    undone_at: Optional[datetime]
    undone_by: Optional[str]
    # only the last one: the next ones stand on it
    can_undo: bool


# ---------------------------------------------------------------- in the background

class JobBody(Camel):
    # false — a preview: nothing is written
    write: bool
    body: ImportBody


class JobView(Camel):
    id: uuid.UUID
    write: bool
    files: list[str]
    state: Literal["running", "done", "failed"]
    # rows of the lists; when all are taken, the changes are being saved
    done: int
    total: int
    result: Optional[ImportResult] = None
    error: Optional[str] = None


# ---------------------------------------------------------------- an old order

class BafOrderView(Camel):
    id: uuid.UUID
    number: str
    date: str
    contact_id: Optional[uuid.UUID]
    company_id: Optional[uuid.UUID]
    contact_name: Optional[str]
    company_name: Optional[str]
    total: float
    paid: float
    state: str
    payment: str
    method: Optional[str]
    manager: str
    deadline: Optional[str]
    open: bool
    lines: list[dict[str, Any]]
    order_id: Optional[uuid.UUID]
    order_number: Optional[str]
