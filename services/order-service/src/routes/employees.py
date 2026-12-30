"""«Працівники»: people, their sign-in, schedules and shifts. The admin edits, everyone of the workshop sees who works when."""
import uuid
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db, require_role
from src.models.production import WorkNorms, WorkPins
from src.models.staff import Branches, Employees, Shifts, WorkSchedules
from src.models.user import Users
from src.schemas.staff import (
    AccessLink,
    DistributeInput,
    EmployeeInput,
    EmployeeResponse,
    EmployeesState,
    ShiftInput,
    Skill,
    WorkSchedule,
)
from src.services import clients, people, production, staff
from src.services.access import STAFF_ROLES, close_sessions, drop_link, full_name, link_token, role_of, roles_of, utcnow
from src.services.rights import require_right
from src.services.work_hours import distribute, shift_branch

router = APIRouter(tags=["employees"])
admin_only = require_role("admin")

# «Працівники» may be given to another role; sign-in and rights of people stay with the admin
may_edit = require_right("employees")

NOT_FOUND = "Працівника не знайдено"


def _dump(model: Any) -> Any:
    return model.model_dump(mode="json", by_alias=True)


def _by_id(value: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError:
        raise staff.missing("Запис не знайдено")


async def _employee(db: AsyncSession, employee_id: uuid.UUID) -> Employees:
    e = await db.get(Employees, employee_id)
    if not e:
        raise staff.missing(NOT_FOUND)
    return e


def _keep_access(body: EmployeeInput, e: Employees | None) -> None:
    """Without this the right to the section would be a way to become an admin."""
    if not e:
        if "admin" in body.roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Права дає лише адміністратор")
        body.access.enabled = False
        return
    contacts = staff.clean_contacts(body.email, body.phone)
    if e.user.is_active and contacts != (e.user.email or "", e.user.phone1 or ""):
        # both are a login of the person
        raise HTTPException(status.HTTP_403_FORBIDDEN, "E-mail і телефон людини, яка входить у систему, змінює адміністратор")
    body.role, body.roles, body.access.enabled = role_of(e.user), roles_of(e.user), e.user.is_active


async def _save(db: AsyncSession, message: str) -> None:
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise staff.conflict(message)


@router.get("/employees", response_model=EmployeesState)
async def list_employees(
    request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(require_role(*STAFF_ROLES))
):
    return await staff.employees_state(db, user, request)


@router.put("/employees/{employee_id}", response_model=EmployeeResponse)
async def save_employee(
    employee_id: str,
    body: EmployeeInput,
    request: Request,
    db: AsyncSession = Depends(get_db),
    me: Users = Depends(may_edit),
):
    e = None if employee_id == "new" else await _employee(db, _by_id(employee_id))
    admin = role_of(me) == "admin"
    if not admin:
        _keep_access(body, e)
    user = e.user if e else Users(name=body.name, hashed_password=None)
    email, phone = staff.clean_contacts(body.email, body.phone)
    card = None if e or not body.contact_id else await clients.get_client(db, "contacts", body.contact_id, lock=True)
    if card and await people.employee_of(db, card.id):
        raise staff.conflict("Це вже працівник")
    main = {"phone": user.phone1 or "", "email": user.email or "", "telegram": people._telegram(user.telegram or "")}
    await staff.check_employee(db, body, e and e.id, email, phone)

    branches = {str(b.id): b.name for b in await staff.all_branches(db)}
    scope = await staff.scope_of(db, me, request)
    branch_id = body.branch_id or (scope[0] if len(scope) == 1 else (await staff.my_branches(db, me))[1])
    extra = [str(x) for x in dict.fromkeys(body.extra_branch_ids) if str(x) != branch_id]
    if branch_id not in branches or any(x not in branches for x in extra):
        raise staff.bad("Такої філії вже немає")

    if e:
        if admin and e.id == me.id and (body.role != "admin" or not body.access.enabled):
            raise staff.conflict("Не можна забрати доступ адміністратора в себе")
        shifts = (await staff.all_shifts(db, e.id)).get(str(e.id), {})
        lost = [
            (d, str(h.branch_id or e.branch_id))
            for d, h in shifts.items()
            if h
            and d >= staff.today().isoformat()
            and not staff.can_work_at(body.role, branch_id, extra, h.branch_id or e.branch_id)
        ]
        if lost:
            days = ", ".join(f"{d[8:]}.{d[5:7]}" for d, _ in lost)
            raise staff.conflict(f"Є зміни у філії «{branches[lost[0][1]]}»: {days}. Спершу зніміть їх")

    was_active = user.is_active if e else None
    user.name, user.lastname = body.name, body.lastname
    user.email, user.phone1 = email or None, phone or None
    user.role_id, user.extra_roles = await staff.role_id(db, body.role), body.roles[1:]
    user.is_active = body.access.enabled
    if not e:
        if card:
            user.telegram = main["telegram"] = people.identity(card)["telegram"] or None
        db.add(user)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            raise staff.conflict("Такий e-mail уже використовується")
        e = Employees(id=user.id, contact_id=card and card.id)
        db.add(e)
    e.title, e.plan, e.schedule_id = body.title, body.plan, body.schedule_id
    e.other_job = _dump(body.other_job) if body.other_job else None
    e.absences = [_dump(a) for a in body.absences]
    e.branch_id, e.extra_branch_ids = uuid.UUID(branch_id), extra
    if was_active != user.is_active:
        e.access_changed_at, e.access_changed_by = utcnow(), full_name(me)
        if not user.is_active:
            drop_link(e)
            await close_sessions(db, user.id)
    contact = await people.write_card(db, me, e, user, main)
    await people.rename_supplier(db, "contacts", contact)
    if card:
        clients.log(db, me, card.id, "Додано роль «Працівник»", e.title)
    await _save(db, "Такий e-mail уже використовується")
    await db.refresh(user)
    await db.refresh(e)
    return staff.employee_out(e, admin)


async def _link(db: AsyncSession, e: Employees) -> AccessLink:
    token = link_token(e)
    await db.commit()
    return AccessLink(token=token, employee=staff.employee_out(e, admin=True))


@router.post("/employees/{employee_id}/link", response_model=AccessLink)
async def copy_link(employee_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    """The link for the first password; the same one while it is valid."""
    e = await _employee(db, employee_id)
    if not e.user.is_active:
        raise staff.conflict("Вхід вимкнено")
    if e.user.hashed_password:
        raise staff.conflict("Працівник уже має пароль")
    return await _link(db, e)


@router.post("/employees/{employee_id}/reset", response_model=AccessLink)
async def reset_password(employee_id: uuid.UUID, db: AsyncSession = Depends(get_db), me: Users = Depends(admin_only)):
    """Drops the password, closes every session of the person and gives a new link."""
    e = await _employee(db, employee_id)
    if e.id == me.id:
        raise staff.conflict("Свій пароль можна змінити в профілі")
    if not e.user.is_active:
        raise staff.conflict("Вхід вимкнено")
    e.user.hashed_password = None
    e.user.password_changed_at = utcnow()
    drop_link(e)
    await close_sessions(db, e.id)
    return await _link(db, e)


@router.delete("/employees/{employee_id}", status_code=status.HTTP_204_NO_CONTENT)
async def drop_role(employee_id: uuid.UUID, db: AsyncSession = Depends(get_db), me: Users = Depends(admin_only)):
    """Takes the role of an employee from the card."""
    await people.drop_employee(db, me, await _employee(db, employee_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- skills

async def _skills(db: AsyncSession, e: Employees) -> list[Skill]:
    """The operations the branches of the person can do."""
    shop = await production.load_shop(db)
    places = [b for b in shop.workshops if staff.can_work_at(role_of(e.user), e.branch_id, e.extra_branch_ids, b)]
    own = {o["key"] for b in places for o in shop.branch_ops(b)[0] if not o.get("absent")}
    return [
        Skill(key=o["key"], kind=o["kind"], name=o["name"], machine_name=o["machineName"], level=o["people"].get(str(e.id), "none"))
        for o in shop.ops if o["key"] in own
    ]


@router.get("/employees/{employee_id}/skills", response_model=list[Skill])
async def get_skills(employee_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(may_edit)):
    return await _skills(db, await _employee(db, employee_id))


@router.put("/employees/{employee_id}/skills", response_model=list[Skill])
async def put_skills(
    employee_id: uuid.UUID, body: dict[str, Literal["main", "backup", "none"]],
    db: AsyncSession = Depends(get_db), _: Users = Depends(may_edit),
):
    """Only what this person does; the norms and the other people of an operation stay as they are."""
    e = await _employee(db, employee_id)
    now = {s.key: s.level for s in await _skills(db, e)}
    if set(body) - set(now):
        raise staff.bad("Операції вже немає. Оновіть сторінку")
    for key, level in body.items():
        if level == now[key]:
            continue
        row = await db.get(WorkNorms, key, with_for_update=True)
        if not row:
            row = WorkNorms(key=key, setup_min=production.NORM["setupMin"], per_hour=None, people={})
            db.add(row)
        others = {k: v for k, v in row.people.items() if k != str(e.id)}
        row.people = others if level == "none" else {**others, str(e.id): level}
    await db.commit()
    return await _skills(db, e)


# ---------------------------------------------------------------- schedules

@router.put("/work-schedules/{schedule_id}", response_model=WorkSchedule)
async def save_schedule(
    schedule_id: str, body: WorkSchedule, db: AsyncSession = Depends(get_db), _: Users = Depends(may_edit)
):
    staff.check_schedule(body)
    s = None if schedule_id == "new" else await db.get(WorkSchedules, _by_id(schedule_id))
    if schedule_id != "new" and not s:
        raise staff.missing("Графік не знайдено")
    if not s:
        s = WorkSchedules()
        db.add(s)
    s.name, s.rule = body.name, _dump(body.rule)
    await _save(db, "Графік з такою назвою вже є")
    return WorkSchedule(id=str(s.id), name=s.name, rule=s.rule)


@router.delete("/work-schedules/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_schedule(schedule_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Users = Depends(may_edit)):
    used = [full_name(e.user) for e in await staff.all_employees(db) if e.schedule_id == schedule_id]
    if used:
        raise staff.conflict(f"За цим графіком працюють: {', '.join(used)}")
    s = await db.get(WorkSchedules, schedule_id)
    if s:
        await db.delete(s)
        await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- shifts

async def _put_shift(db: AsyncSession, employee_id: uuid.UUID, day: date, hours: dict | None, branch_id: uuid.UUID | None) -> None:
    row = await db.get(Shifts, (employee_id, day))
    if not row:
        row = Shifts(employee_id=employee_id, day=day)
        db.add(row)
    row.start, row.end = (hours["start"], hours["end"]) if hours else (None, None)
    row.branch_id = branch_id if hours else None


async def _place(db: AsyncSession, e: Employees, day: date) -> str | None:
    """The branch the person works in on a day."""
    branch = await db.get(Branches, e.branch_id)
    schedules = {s.id: _dump(s.rule) for s in await staff.all_schedules(db)}
    shifts = {k: {d: h and _dump(h) for d, h in v.items()} for k, v in (await staff.all_shifts(db, e.id)).items()}
    return shift_branch(_dump(staff.employee_out(e, admin=False)), day, branch.hours, schedules, shifts)


@router.put("/shifts/{employee_id}/{day}")
async def save_shift(
    employee_id: uuid.UUID,
    day: date,
    body: ShiftInput,
    db: AsyncSession = Depends(get_db),
    _: Users = Depends(may_edit),
):
    e = await _employee(db, employee_id)
    h = body.hours
    if h and not staff.hours_ok(h):
        raise staff.bad("Кінець зміни має бути пізніше за початок")
    if h and h.branch_id:
        known = await db.get(Branches, h.branch_id)
        if not known or not staff.can_work_at(role_of(e.user), e.branch_id, e.extra_branch_ids, h.branch_id):
            raise staff.bad("Працівник не працює в цій філії")
    was = await _place(db, e, day)
    if "hours" in body.model_fields_set:
        # the branch is written at once, so the shift stays there when the main branch changes
        await _put_shift(db, e.id, day, h and h.model_dump(), h and (h.branch_id or e.branch_id))
    elif row := await db.get(Shifts, (e.id, day)):
        await db.delete(row)
    await db.flush()
    # the work put on the person by hand for this day cannot follow to another branch
    moved = [
        p for p in (await db.execute(select(WorkPins).where(WorkPins.employee_id == e.id))).scalars()
        if not p.start or p.start.startswith(day.isoformat())
    ] if was and await _place(db, e, day) != was else []
    for p in moved:
        await db.delete(p)
    await db.commit()
    return {"unpinned": len(moved)}


@router.post("/shifts/distribute")
async def distribute_shifts(body: DistributeInput, db: AsyncSession = Depends(get_db), _: Users = Depends(may_edit)):
    branch = await db.get(Branches, body.branch_id)
    if not branch:
        raise staff.bad("Виберіть філію")
    if not body.ids:
        raise staff.bad("Виберіть працівників")
    if not 0 <= (body.to - body.from_).days <= 62:
        raise staff.bad("Перевірте період")
    everybody = {e.id: e for e in await staff.all_employees(db)}
    people = [_dump(staff.employee_out(everybody[i], admin=False)) for i in dict.fromkeys(body.ids) if i in everybody]
    hours = {str(b.id): b.hours for b in await staff.all_branches(db)}
    schedules = {s.id: _dump(s.rule) for s in await staff.all_schedules(db)}
    shifts = {
        person: {d: h and _dump(h) for d, h in days.items()} for person, days in (await staff.all_shifts(db)).items()
    }
    at = str(branch.id)

    def busy(e: dict, day: date) -> bool:
        return (shift_branch(e, day, hours[e["branchId"]], schedules, shifts) or at) != at

    # seconds of counting for a long period: not in the loop that answers everybody else
    result = await run_in_threadpool(
        distribute, people, branch.hours, body.model_dump(by_alias=True), busy
    )
    if body.apply:
        for person, days in result["shifts"].items():
            for d, h in days.items():
                await _put_shift(db, uuid.UUID(person), date.fromisoformat(d), h, branch.id)
        await db.commit()
    return result
