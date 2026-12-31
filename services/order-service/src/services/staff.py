"""Rules of «Працівники» and «Філії»."""
import re
import uuid
from datetime import date, datetime
from typing import Any, Iterable, Optional
from zoneinfo import ZoneInfo

from fastapi import HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.reference import Roles
from src.models.staff import Branches, Employees, Shifts, WorkSchedules
from src.models.user import Users
from src.schemas.staff import (
    BranchHours,
    BranchInput,
    CalendarBranch,
    EmployeeInput,
    EmployeeResponse,
    EmployeesState,
    Hours,
    ShiftHours,
    WorkSchedule,
)
from src.services.access import access_of, email_valid, role_of, roles_of
from src.services.work_hours import to_min
from src.services.rights import has_right
from src.utils.phone import normalize_phone, validate_phone

KYIV = ZoneInfo("Europe/Kyiv")
ALL = "all"


def bad(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail)


def conflict(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, detail)


def missing(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, detail)


def today() -> date:
    return datetime.now(KYIV).date()


# ---------------------------------------------------------------- branches

async def all_branches(db: AsyncSession) -> list[Branches]:
    found = await db.execute(select(Branches).order_by(Branches.created_at, Branches.id))
    return list(found.scalars().all())


async def my_branches(db: AsyncSession, user: Users) -> tuple[list[Branches], str, bool]:
    """The branches the person may see, the main one, and whether «Філії, які видно» is «Усі»."""
    branches = await all_branches(db)
    me = await db.get(Employees, user.id)
    home = str(me.branch_id) if me else str(branches[0].id)
    if await has_right(db, user, "branches_all"):
        return branches, home, True
    own = {home, *(me.extra_branch_ids if me else [])}
    return [b for b in branches if str(b.id) in own], home, False


async def scope_of(db: AsyncSession, user: Users, request: Request) -> list[str]:
    """Ids of the branches of a request: the choice in the header, never a branch the person may not see."""
    branches, home, sees_all = await my_branches(db, user)
    ids = [str(b.id) for b in branches]
    asked = request.query_params.get("branchId") or request.headers.get("x-branch-id")
    if asked in ids:
        return [asked]
    if sees_all:
        return ids
    return ids if asked == ALL and len(ids) == len(await all_branches(db)) else [home]


def full_address(b: Branches) -> str:
    return ", ".join(x for x in (b.city, b.address) if x)


def hours_text(h: dict) -> str:
    """«Пн–пт 10:00–19:00»"""
    names = ("пн", "вт", "ср", "чт", "пт", "сб", "нд")
    groups: list[list[int]] = []
    for d in h["days"]:
        if groups and groups[-1][-1] == d - 1:
            groups[-1].append(d)
        else:
            groups.append([d])
    days = [f"{names[g[0] - 1]}–{names[g[-1] - 1]}" if len(g) > 2 else ", ".join(names[d - 1] for d in g) for g in groups]
    text = "; ".join(f"{x} {h['start']}–{h['end']}" for x in days)
    return text[:1].upper() + text[1:]


def phone_ok(p: str) -> bool:
    return not p or bool(re.fullmatch(r"\+380\d{9}|0800\d{6}", p))


def check_hours(h: BranchHours) -> None:
    if not h.days:
        raise bad("Виберіть робочі дні")
    if to_min(h.end) <= to_min(h.start):
        raise bad("Кінець дня має бути пізніше за початок")
    if h.lunch_minutes and not (
        to_min(h.start) <= to_min(h.lunch_start) and to_min(h.lunch_start) + h.lunch_minutes <= to_min(h.end)
    ):
        raise bad("Обід має бути в межах робочого дня")


def check_branch(b: BranchInput, others: Iterable[Branches]) -> None:
    others = list(others)
    h = b.hours
    if not b.name:
        raise bad("Вкажіть назву")
    if any(x.name.strip().lower() == b.name.lower() for x in others):
        raise bad("Філія з такою назвою вже є")
    if not b.address:
        raise bad("Вкажіть адресу")
    if b.map and (not b.map.startswith("https://") or len(b.map.split()) != 1 or b.map == "https://"):
        raise bad("Посилання на мапу має починатися з https://")
    if not (phone_ok(b.phone) and phone_ok(b.messenger_phone)):
        raise bad("Перевірте номер телефону")
    if not b.workshop and not any(x.workshop for x in others):
        raise bad("Цех має бути хоча б в одній філії")
    if not b.pickup and not any(x.pickup for x in others):
        raise bad("Видавати замовлення має хоча б одна філія")
    check_hours(h)


# ---------------------------------------------------------------- employees

def employee_out(e: Employees, admin: bool) -> EmployeeResponse:
    u = e.user
    return EmployeeResponse(
        id=e.id,
        name=u.name,
        lastname=u.lastname or "",
        title=e.title,
        phone=u.phone1 or "",
        email=u.email or "",
        role=role_of(u),
        roles=roles_of(u),
        contact_id=e.contact_id,
        plan=e.plan,
        schedule_id=e.schedule_id,
        other_job=e.other_job,
        absences=e.absences,
        branch_id=e.branch_id,
        extra_branch_ids=e.extra_branch_ids,
        access=access_of(e) if admin else None,
    )


async def all_employees(db: AsyncSession) -> list[Employees]:
    found = await db.execute(select(Employees).order_by(Employees.created_at, Employees.id))
    return list(found.scalars().all())


async def all_shifts(db: AsyncSession, employee_id: Optional[uuid.UUID] = None) -> dict[str, dict[str, Optional[ShiftHours]]]:
    q = select(Shifts).order_by(Shifts.day)
    rows = (await db.execute(q if employee_id is None else q.where(Shifts.employee_id == employee_id))).scalars()
    out: dict[str, dict[str, Optional[ShiftHours]]] = {}
    for s in rows:
        hours = ShiftHours(start=s.start, end=s.end, branch_id=s.branch_id) if s.start and s.end else None
        out.setdefault(str(s.employee_id), {})[s.day.isoformat()] = hours
    return out


async def all_schedules(db: AsyncSession) -> list[WorkSchedule]:
    found = await db.execute(select(WorkSchedules).order_by(WorkSchedules.created_at, WorkSchedules.id))
    return [WorkSchedule(id=str(s.id), name=s.name, rule=s.rule) for s in found.scalars()]


async def employees_state(db: AsyncSession, user: Users, request: Request) -> EmployeesState:
    """People of the chosen branch, its own and those who also work there; every branch is in the calendar."""
    scope = set(await scope_of(db, user, request))
    admin = role_of(user) == "admin"
    people = [e for e in await all_employees(db) if scope & {str(e.branch_id), *e.extra_branch_ids}]
    shifts = await all_shifts(db)
    return EmployeesState(
        employees=[employee_out(e, admin) for e in people],
        branches=[
            CalendarBranch(id=b.id, name=b.name, workshop=b.workshop, hours=BranchHours(**b.hours))
            for b in await all_branches(db)
        ],
        schedules=await all_schedules(db),
        shifts={k: v for k, v in shifts.items() if k in {str(e.id) for e in people}},
    )


def can_work_at(role: str, branch_id: Any, extra: Iterable[Any], at: Any) -> bool:
    """«Основна філія» and «Також працює»; an admin may take a shift in any branch."""
    return role == "admin" or str(at) in {str(branch_id), *(str(x) for x in extra)}


def hours_ok(h: Hours) -> bool:
    return to_min(h.end) > to_min(h.start)


def check_schedule(s: WorkSchedule) -> None:
    if not s.name:
        raise bad("Вкажіть назву графіка")
    check_rule(s.rule)


def check_rule(r: Any) -> None:
    if r.type == "cycle":
        if not hours_ok(r):
            raise bad("Кінець зміни має бути пізніше за початок")
        if r.on < 1 or r.off < 0:
            raise bad("Вкажіть кількість робочих і вихідних днів")
        return
    days = [h for w in r.weeks for h in w.values()]
    if not days:
        raise bad("Виберіть хоча б один робочий день")
    if not all(hours_ok(h) for h in days):
        raise bad("Кінець зміни має бути пізніше за початок")


async def check_contacts(db: AsyncSession, user_id: Optional[uuid.UUID], email: str, phone: str) -> None:
    """Both are a login, so nobody else may have them."""
    if email and not email_valid(email):
        raise bad("Перевірте e-mail")
    if phone and not validate_phone(phone):
        raise bad("Перевірте номер телефону")
    if email:
        found = await db.execute(select(Users.id).where(func.lower(Users.email) == email))
        if any(x != user_id for x in found.scalars()):
            raise conflict("Такий e-mail уже використовується")
    if phone:
        found = await db.execute(select(Users.id).where(Users.phone1 == phone))
        if any(x != user_id for x in found.scalars()):
            raise conflict("Такий телефон уже використовується")


def clean_contacts(email: str, phone: str) -> tuple[str, str]:
    """A wrong phone stays as it is typed: check_contacts names the mistake."""
    phone = phone.strip()
    return email.strip().lower(), normalize_phone(phone) if validate_phone(phone) else phone


async def check_employee(db: AsyncSession, b: EmployeeInput, user_id: Optional[uuid.UUID], email: str, phone: str) -> None:
    if not b.name or not b.lastname:
        raise bad("Вкажіть імʼя й прізвище")
    if not b.title:
        raise bad("Вкажіть посаду")
    if b.access.enabled and not email:
        raise bad("Для входу в систему потрібен e-mail")
    if any(a.to < a.from_ for a in b.absences):
        raise bad("Відсутність: дата «по» раніша за дату «з»")
    if b.other_job:
        check_rule(b.other_job.rule)
    if b.schedule_id and not await db.get(WorkSchedules, b.schedule_id):
        raise bad("Такого графіка вже немає")
    await check_contacts(db, user_id, email, phone)


async def role_id(db: AsyncSession, name: str) -> uuid.UUID:
    return (await db.execute(select(Roles.id).where(Roles.role == name))).scalar_one()
