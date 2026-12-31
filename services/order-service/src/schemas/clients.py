"""Contract of «Клієнти» of admin-v2 (types/clients.ts): camelCase."""
import uuid
from datetime import date, datetime
from typing import Annotated, Any, Literal, Optional

from pydantic import Field, StringConstraints

from src.schemas.staff import Camel, Text

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Role = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Kind = Literal["contacts", "companies"]
Balance = Literal["all", "debt", "overpaid"]
Linked = Literal["all", "with", "personal"]


class Point(Camel):
    kind: Literal["phone", "email", "telegram", "viber", "whatsapp", "instagram"]
    value: Text


class Address(Camel):
    id: Text
    label: Text
    type: Literal["np", "pickup", "taxi"]
    is_default: bool


class ContactInput(Camel):
    """In a change only what is sent is written."""

    name: Name = ""
    points: list[Point] = Field(default=[], max_length=50)
    addresses: list[Address] = Field(default=[], max_length=50)
    # the surname inside `name`: an employee has it apart
    lastname: Optional[Text] = None
    # «Це інша людина»: a record with the same phone may be saved and gets no mark
    ignore_duplicates: bool = False


class CompanyInput(Camel):
    name: Name = ""
    full_name: Text = ""
    code: Optional[Text] = None
    address: Text = ""
    email: Optional[Text] = None
    phone: Optional[Text] = None
    iban: Optional[Text] = None
    vat: Optional[bool] = None
    tax: Optional[Literal["single", "general"]] = None
    edo: bool = False
    addresses: list[Address] = Field(default=[], max_length=50)
    ignore_duplicates: bool = False


class ClientInput(Camel):
    """A new contact, a new company or both; a company comes with a contact, only a supplier may have none.

    `supplier` — which of the two supplies; `client` — whether it also buys."""

    contact: Optional[ContactInput] = None
    company: Optional[CompanyInput] = None
    link_contact_id: Optional[uuid.UUID] = None
    link_company_id: Optional[uuid.UUID] = None
    role: Role = "контактна особа"
    supplier: Optional[Literal["contacts", "companies"]] = None
    client: bool = True


class ClientIds(Camel):
    contact_id: Optional[uuid.UUID]
    company_id: Optional[uuid.UUID]


class ClientOut(Camel):
    id: uuid.UUID
    name: str
    addresses: list[Address]
    balance: float = 0
    orders_count: int = 0
    orders_sum: float = 0
    last_order_at: Optional[datetime] = None
    # Contract of admin-v2 types/clients.ts: the terms valid today
    contract: Optional[dict[str, Any]] = None
    manager_name: Optional[str]
    # «12.2026»
    since: str
    duplicate_of: Optional[uuid.UUID]


class ContactOut(ClientOut):
    points: list[Point]


class CompanyOut(ClientOut):
    full_name: str
    code: Optional[str]
    address: str
    email: Optional[str]
    phone: Optional[str]
    iban: Optional[str]
    vat: Optional[bool]
    tax: Optional[str]
    edo: bool
    source: Optional[str]


class CompanyOfContact(Camel):
    company: CompanyOut
    role: str
    is_main: bool


class ContactOfCompany(Camel):
    contact: ContactOut
    role: str
    is_main: bool


class SupplierCard(Camel):
    # the row of the dictionary
    id: str
    items: int
    receipts: int
    last_at: Optional[datetime]
    # ₴ this year; None — the person does not see the money of the shop
    year_sum: Optional[float]


class CardView(Camel):
    """One card, several roles."""

    roles: list[Literal["client", "employee", "supplier"]] = []
    supplier: Optional[SupplierCard] = None


class ContactView(ContactOut, CardView):
    companies: list[CompanyOfContact]
    employee_id: Optional[uuid.UUID] = None
    # of an employee: the surname apart, and what this user may not change
    lastname: Optional[str] = None
    locked: list[Literal["name", "phone", "email"]] = []


class CompanyView(CompanyOut, CardView):
    members: list[ContactOfCompany]


class CardRoles(Camel):
    """Not sent — as it was."""

    client: Optional[bool] = None
    supplier: Optional[bool] = None


class SupplierRow(Camel):
    id: str
    kind: Kind
    client_id: uuid.UUID
    name: str
    is_client: bool
    phone: Optional[str]
    main_contact: Optional[str]
    items: int
    last_at: Optional[datetime]


class Supply(Camel):
    id: uuid.UUID
    number: str
    at: datetime
    state: str
    invoice_no: str
    summary: str
    amount: Optional[float]


class ClientOrder(Camel):
    id: uuid.UUID
    number: str
    created_at: datetime
    # None — an old order of BAF, `baf_state` is what it had there
    status: Optional[str]
    baf_state: Optional[str] = None
    total: float
    summary: str


class ClientRow(Camel):
    id: uuid.UUID
    name: str
    balance: float = 0
    orders_sum: float = 0
    orders_count: int = 0
    last_order_at: Optional[datetime] = None
    manager_name: Optional[str]
    duplicate_of: Optional[uuid.UUID]


class ContactRow(ClientRow):
    phone: Optional[str]
    messengers: list[str]
    telegram: Optional[str]
    main_company: Optional[str]
    companies_extra: int


class CompanyRow(ClientRow):
    code: Optional[str]
    main_contact: Optional[str]
    contacts_extra: int
    source: Optional[str]
    edo: bool
    contract: Optional[str] = None


class ContactPage(Camel):
    total: int
    items: list[ContactRow]
    next_cursor: Optional[str]


class CompanyPage(Camel):
    total: int
    items: list[CompanyRow]
    next_cursor: Optional[str]


class Count(Camel):
    count: int


class ContactHit(Camel):
    id: uuid.UUID
    name: str
    phone: Optional[str]
    companies: list[str]
    duplicate: bool


class CompanyHit(Camel):
    id: uuid.UUID
    name: str
    code: Optional[str]
    contacts_count: int


class ClientSearch(Camel):
    contacts: list[ContactHit]
    companies: list[CompanyHit]


class Duplicate(Camel):
    id: uuid.UUID
    name: str
    phone: Optional[str]
    code: Optional[str]
    companies: list[str]
    # the same phone, e-mail or code: saved only after «Це інша людина»
    exact: bool


class MemberInput(Camel):
    contact_id: uuid.UUID
    company_id: uuid.UUID
    role: Optional[Role] = None
    is_main: Optional[bool] = None
    is_main_contact: Optional[bool] = None
    # a date ends the link; not sent or null — the link is on
    until: Optional[date] = None


class Member(Camel):
    contact_id: uuid.UUID
    company_id: uuid.UUID
    role: str
    is_main: bool
    is_main_contact: bool
    since: date
    until: Optional[date]


class MergeInput(Camel):
    keep_id: uuid.UUID
    merge_id: uuid.UUID
    # values taken from the record that goes away; the rest stays as it is in the one that is kept
    fields: list[Literal["name", "phone", "email", "code", "iban", "manager"]] = []


class Event(Camel):
    id: str
    at: datetime
    author: str
    text: str
    sub: Optional[str]


class TabFilter(Camel):
    q: Optional[Text] = None
    balance: Balance = "all"
    companies: Linked = "all"
    min_orders: int = Field(default=0, ge=0)


class Tab(Camel):
    id: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=24)]
    kind: Kind
    filter: TabFilter
    order: int = 0
