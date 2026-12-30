"""Contract of «Графік робіт» and «Операції й норми» of admin-v2 (features/production/types.ts): camelCase."""
import uuid
from typing import Annotated, Literal, Optional

from pydantic import AfterValidator, Field, StringConstraints

from src.schemas.staff import HHMM, BranchHours, Camel
from src.services.plan import parse


def _real(text: str) -> str:
    parse(text)
    return text


# a local minute: 2026-11-25T10:00
Minute = Annotated[str, StringConstraints(pattern=r"^\d{4}-\d\d-\d\dT\d\d:\d\d$"), AfterValidator(_real)]
Kind = Literal["print", "coat", "cut", "post", "pack"]
Level = Literal["main", "backup"]


class WorkOp(Camel):
    key: str
    kind: Kind
    name: str
    machine_id: Optional[str]
    machine_name: Optional[str]
    broken: bool
    unit: str
    setup_min: float
    per_hour: Optional[float]
    is_default: bool
    people: dict[str, Level]


class NormInput(Camel):
    key: str
    setup_min: float = Field(ge=0, le=6000, allow_inf_nan=False)
    per_hour: Optional[float] = Field(default=None, gt=0, le=10_000_000, allow_inf_nan=False)
    people: dict[uuid.UUID, Level]
    # only for a work of the nomenclature; not sent — as it was
    machine_id: Optional[uuid.UUID] = None


class Segment(Camel):
    start: str
    end: str


class Moved(Camel):
    """Who has handed the work over."""

    by: str
    at: str
    # whose it was
    was: Optional[str]


class PlanTask(Camel):
    id: str
    order: str
    client: str
    deadline: Optional[str]
    item: str
    op: str
    op_name: str
    kind: Kind
    machine_id: Optional[str]
    machine_name: Optional[str]
    qty: float
    unit: str
    employee_id: str
    segments: list[Segment]
    minutes: int
    pinned: bool
    moved: Optional[Moved] = None


class BlockedStep(Camel):
    order: str
    item: str
    op_name: str
    reason: str


class OrderReady(Camel):
    order: str
    client: str
    ready_at: str
    deadline: Optional[str]
    late_min: int
    tight: bool


class PlanPerson(Camel):
    id: str
    name: str
    title: str
    plan: str
    days: dict[str, list[Segment]]


class Machine(Camel):
    id: str
    name: str


class BranchPlan(Camel):
    branch_id: str
    name: str
    branch: BranchHours
    people: list[PlanPerson]
    machines: list[Machine]
    tasks: list[PlanTask]
    orders: list[OrderReady]
    blocked: list[BlockedStep]


class PlanResponse(Camel):
    from_: str = Field(alias="from")
    to: str
    plans: list[BranchPlan]


class Step(Camel):
    op: str = Field(max_length=160)
    qty: float = Field(ge=0, le=100_000_000, allow_inf_nan=False)


class ReadyItem(Camel):
    id: str = ""
    name: str = Field(default="", max_length=300)
    steps: list[Step] = Field(max_length=100)
    dry_hours: float = Field(default=0, ge=0, le=1000, allow_inf_nan=False)


class ReadyInput(Camel):
    items: list[ReadyItem] = Field(max_length=100)
    # the number of an order that already exists
    order: Optional[str] = Field(default=None, max_length=16)
    branch_id: Optional[uuid.UUID] = None
    production_branch_id: Optional[uuid.UUID] = None


class BranchReady(Camel):
    branch_id: str
    ready_at: Optional[str]
    missing: list[str]


class ReadyResponse(Camel):
    ready_at: Optional[str]
    work_end: Optional[str]
    standard_at: str
    work_min: int
    dry_hours: float
    tasks: list[PlanTask]
    blocked: list[BlockedStep]
    production_branch_id: str
    branches: list[BranchReady]


class PinInput(Camel):
    employee_id: Optional[uuid.UUID] = None
    start: Optional[Minute] = None


class SettingsForm(Camel):
    """«Налаштування розрахунку»: the rule of the ready time and the hours of the branch."""

    branch_id: uuid.UUID
    branch: BranchHours
    buffer_min: int = Field(ge=0, le=10_000)
    cutoff: HHMM
    standard_ready: HHMM
    use_reserve: bool
    backup_gain_min: int = Field(ge=0, le=100_000)
