"""Contract of «Працівники» and «Філії» of admin-v2 (features/production/types.ts, features/branches/types.ts): camelCase."""
import uuid
from datetime import date, datetime
from typing import Annotated, Literal, Optional, Union, get_args

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from pydantic.alias_generators import to_camel

HHMM = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]
StaffRole = Literal["admin", "manager", "prepress", "postpress"]


class Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class Hours(Camel):
    start: HHMM
    end: HHMM


def _week_days(days: list[int]) -> list[int]:
    if any(d < 1 or d > 7 for d in days):
        raise ValueError("days are 1 to 7")
    return sorted(set(days))


class BranchHours(Hours):
    days: Annotated[list[int], AfterValidator(_week_days)]
    lunch_start: HHMM
    lunch_minutes: int = Field(ge=0, le=600)


class WeeklyRule(Camel):
    type: Literal["weekly"]
    from_: date = Field(alias="from")
    # one dict per week, 1 — Monday … 7 — Sunday
    weeks: list[dict[Annotated[int, Field(ge=1, le=7)], Hours]] = Field(min_length=1, max_length=12)


class CycleRule(Hours):
    type: Literal["cycle"]
    from_: date = Field(alias="from")
    on: int = Field(le=60)
    off: int = Field(le=60)


Rule = Annotated[Union[WeeklyRule, CycleRule], Field(discriminator="type")]


class WorkSchedule(Camel):
    id: str = ""
    name: Text
    rule: Rule


class Absence(Camel):
    id: str
    type: Literal["vacation", "sick", "dayoff"]
    from_: date = Field(alias="from")
    to: date


class OtherJob(Camel):
    rule: Rule
    travel_min: int = Field(ge=0, le=600)


class AccessInput(Camel):
    enabled: bool


class Access(AccessInput):
    """Sign-in of an employee; only the admin sees it."""

    # new — never set a password; reset — the password was dropped; active — signs in with a password
    state: Literal["new", "reset", "active"]
    last_login_at: Optional[datetime]
    link_until: Optional[datetime]
    changed_at: Optional[datetime]
    changed_by: Optional[str]


class EmployeeBase(Camel):
    name: Text
    lastname: Text
    title: Text
    phone: Text = ""
    email: Text = ""
    plan: Literal["main", "reserve", "none"]
    schedule_id: Optional[uuid.UUID] = None
    other_job: Optional[OtherJob] = None
    absences: list[Absence] = []


class EmployeeInput(EmployeeBase):
    # several access rights; `role` alone is one of them
    roles: list[StaffRole] = []
    role: Optional[StaffRole] = None
    # an existing card (a client, a supplier) becomes an employee; only for a new one
    contact_id: Optional[uuid.UUID] = None
    # empty — the branch chosen in the header
    branch_id: str = ""
    extra_branch_ids: list[uuid.UUID] = []
    access: AccessInput = AccessInput(enabled=True)

    @field_validator("contact_id", mode="before")
    @classmethod
    def _no_card(cls, value: object) -> object:
        # the form of a new person has no card yet
        return value or None

    @model_validator(mode="after")
    def _rights(self) -> "EmployeeInput":
        asked = {*(self.roles or [self.role])} - {None}
        if not asked:
            raise ValueError("no access rights")
        self.roles = [r for r in get_args(StaffRole) if r in asked]
        self.role = self.roles[0]
        return self


class EmployeeResponse(EmployeeBase):
    id: uuid.UUID
    contact_id: Optional[uuid.UUID]
    # the highest one and all of them
    role: StaffRole
    roles: list[StaffRole]
    branch_id: uuid.UUID
    extra_branch_ids: list[uuid.UUID]
    access: Optional[Access] = None


class CalendarBranch(Camel):
    id: uuid.UUID
    name: str
    workshop: bool
    hours: BranchHours


class ShiftHours(Hours):
    branch_id: Optional[uuid.UUID] = None


class EmployeesState(Camel):
    employees: list[EmployeeResponse]
    branches: list[CalendarBranch]
    schedules: list[WorkSchedule]
    shifts: dict[str, dict[str, Optional[ShiftHours]]]


class AccessLink(Camel):
    token: str
    employee: EmployeeResponse


class ShiftInput(Camel):
    # null — a day off; not sent — back to the schedule
    hours: Optional[ShiftHours] = None


class DistributeInput(Camel):
    branch_id: uuid.UUID
    ids: list[uuid.UUID] = Field(max_length=6)
    from_: date = Field(alias="from")
    to: date
    min_shift_min: int = Field(ge=30, le=1440)
    max_week_min: Optional[int] = Field(default=None, ge=0)
    equal_days: bool
    apply: bool = False


class BranchInput(Camel):
    name: Text
    city: Text = ""
    address: Text = ""
    sign: Text = ""
    map: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""
    phone: Text = ""
    messenger_phone: Text = ""
    pickup: bool
    workshop: bool
    shelf: Text = ""
    hours: BranchHours
    transfer_hours: int = Field(default=0, ge=0, le=1000)


class BranchResponse(BranchInput):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)

    id: uuid.UUID


class BranchRow(BranchResponse):
    employees: int
    equipment: int


class ProfileInput(Camel):
    name: Text
    lastname: Text
    phone: Text
    email: Text
    telegram: Text = ""


class PasswordInput(Camel):
    current: str
    next: str = Field(max_length=200)


class SessionRow(Camel):
    id: uuid.UUID
    device: str
    city: str = ""
    at: datetime
    current: bool


class UserAccess(Camel):
    password_at: Optional[datetime]
    sessions: list[SessionRow]


class LinkInput(Camel):
    token: str = Field(max_length=2000)


class LinkPerson(Camel):
    name: str
    email: str


class LinkAccept(LinkInput):
    password: str = Field(max_length=200)


class CompanyAccount(Camel):
    id: Text
    iban: Text
    currency: Literal["UAH", "EUR", "USD"] = "UAH"
    # the main one of its currency
    is_main: bool


class OtherIncome(Camel):
    year: int = Field(ge=0, le=9999)
    amount: float = Field(ge=0, le=1e12, allow_inf_nan=False)


class OwnCompanyInput(Camel):
    form: Literal["fop", "tov"]
    name: Text
    code: Text = ""
    vat_code: Text = ""
    address: Text = ""
    director: Text = ""
    tax: Literal["single2", "single3", "general"]
    vat: bool
    retail: bool
    other_income: OtherIncome
    is_default: bool
    accounts: list[CompanyAccount] = Field(max_length=20)


class OwnCompanyResponse(OwnCompanyInput):
    id: uuid.UUID


class CompaniesState(Camel):
    companies: list[OwnCompanyResponse]
    income: dict[str, float]


class Skill(Camel):
    """An operation of the workshop and what this person does with it."""

    key: str
    kind: str
    name: str
    machine_name: Optional[str]
    level: Literal["main", "backup", "none"]
