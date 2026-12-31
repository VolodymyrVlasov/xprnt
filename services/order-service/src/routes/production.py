"""«Графік робіт», the nearest ready time and «Операції й норми»."""
import uuid
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_current_user, get_db, require_role
from src.models.order import Orders
from src.models.production import PlanSettings, WorkNorms, WorkPins
from src.models.staff import Branches, Employees
from src.models.user import Users
from src.schemas.production import (
    BranchPlan,
    NormInput,
    PinInput,
    PlanResponse,
    ReadyInput,
    ReadyResponse,
    SettingsForm,
    WorkOp,
)
from src.services import bell, order_base, production, staff
from src.services.access import STAFF_ROLES, full_name, utcnow
from src.services.plan import iso, start_of
from src.services.rights import has_right, require_right
from src.services.work_hours import to_hhmm

router = APIRouter(tags=["production"])
admin_only = require_role("admin")
may_edit = require_right("employees")
anybody = require_role(*STAFF_ROLES)


async def may_look(user: Users = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> Users:
    """The section or the widget of the dashboard."""
    if not (await has_right(db, user, "schedule") or await has_right(db, user, "w:schedule")):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Немає доступу до розділу")
    return user


def _plans(shop: production.Shop, scope: list[str], days: list[date]) -> list[BranchPlan]:
    first, last = days[0].isoformat(), days[-1].isoformat()
    out = []
    for b in shop.branches:
        id_ = str(b.id)
        if not b.workshop or id_ not in scope:
            continue
        plan = shop.plan(id_)
        inside = [t for t in plan["tasks"] if any(s["end"][:10] >= first and s["start"][:10] <= last for s in t["segments"])]
        busy = {t["employeeId"] for t in inside}
        people = []
        for e in shop.people:
            hours = {d.isoformat(): shop.intervals(e, d, id_) for d in days}
            if e["plan"] == "none" and e["id"] not in busy or not (e["branchId"] == id_ or e["id"] in busy or any(hours.values())):
                continue
            parts = {d: [{"start": f"{d}T{to_hhmm(a)}", "end": f"{d}T{to_hhmm(z)}"} for a, z in x] for d, x in hours.items()}
            name = f"{e['name']} {e['lastname']}".strip()
            people.append({"id": e["id"], "name": name, "title": e["title"], "plan": e["plan"], "days": parts})
        machines = [{"id": str(m.id), "name": m.short_name or m.name} for m in shop.machines if str(m.branch_id) == id_]
        out.append(BranchPlan(
            branch_id=id_, name=b.name, branch=b.hours, people=people, machines=machines, tasks=inside,
            orders=plan["orders"], blocked=plan["blocked"],
        ))
    return out


@router.get("/production/plan", response_model=PlanResponse)
async def get_plan(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(may_look)):
    try:
        first = date.fromisoformat(request.query_params.get("from") or staff.today().isoformat())
        last = date.fromisoformat(request.query_params.get("to") or first.isoformat())
    except ValueError:
        raise staff.bad("Перевірте період")
    if not 0 <= (last - first).days <= 62:
        raise staff.bad("Перевірте період")
    shop = await production.load_shop(db, since=first)
    scope = await staff.scope_of(db, user, request)
    days = [first + timedelta(days=i) for i in range((last - first).days + 1)]
    plans = await run_in_threadpool(_plans, shop, scope, days)
    return PlanResponse(from_=first.isoformat(), to=last.isoformat(), plans=plans)


def _nearest(shop: production.Shop, branch: str, made: str | None, items: list[dict], number: str | None) -> ReadyResponse:
    made = made or shop.maker(branch, items)
    every = {b: shop.ready(branch, b, items, number) for b in shop.workshops}
    got = every[made]
    text = lambda at: None if at is None else iso(at)  # noqa: E731
    return ReadyResponse(
        ready_at=text(got["readyAt"]), work_end=text(got["end"]), standard_at=iso(shop.standard(branch, made)),
        work_min=sum(t["minutes"] for t in got["tasks"]), dry_hours=max((i["dryHours"] for i in items), default=0),
        tasks=got["tasks"], blocked=got["blocked"], production_branch_id=made,
        branches=[{"branchId": b, "readyAt": text(x["readyAt"]), "missing": x["missing"]} for b, x in every.items()],
    )


@router.post("/production/ready", response_model=ReadyResponse)
async def nearest_ready(
    body: ReadyInput, request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(anybody)
):
    """«Найближчий час готовності» of a new order after everything already in the queue; the queue does not move."""
    shop = await production.load_shop(db)
    q = select(Orders).where(Orders.number == body.order)
    saved = (await db.execute(q)).scalar_one_or_none() if body.order else None
    scope = await staff.scope_of(db, user, request)
    home = scope[0] if len(scope) == 1 else (await staff.my_branches(db, user))[1]
    branch = str(body.branch_id or (saved.branch_id if saved else home))
    made = body.production_branch_id or (saved.production_branch_id if saved else None)
    if branch not in shop.hours or (made and str(made) not in shop.workshops):
        raise staff.bad("Виберіть філію")
    items = [i.model_dump(by_alias=True) for i in body.items]
    return await run_in_threadpool(_nearest, shop, branch, made and str(made), items, body.order)


async def _tell(db: AsyncSession, me: Users, number: str, work: str, was: str, to: Users) -> None:
    """The history of the order and the bell of the one who gets the work."""
    o = await order_base.find_order(db, number)
    order_base.log(db, o, me, "production", f"Роботу передано: {work}", old=was, new=full_name(to))
    if to.id != me.id:
        await bell.ring(db, [to], "assigned", f"Вам передали роботу: {work}", f"{number} · {o.payer_name or o.contact_name}", full_name(me), order=number)


@router.put("/production/tasks/{task_id:path}", status_code=status.HTTP_204_NO_CONTENT)
async def pin_task(task_id: str, body: PinInput, db: AsyncSession = Depends(get_db), me: Users = Depends(anybody)):
    """A change by hand: another person or a later start; empty — back to the automatic plan.

    Anybody of the workshop may hand a work over; who did it, when and whose it was stays in the plan and in the order.
    """
    shop = await production.load_shop(db)
    mine = {str(b.id) for b in (await staff.my_branches(db, me))[0]}
    number = task_id.split(":")[0]
    order = next((o for o in shop.orders if o["number"] == number and o["made"] in mine), None)
    plan = await run_in_threadpool(shop.plan, order["made"]) if order else {"tasks": []}
    task = next((t for t in plan["tasks"] if t["id"] == task_id), None)
    if not task:
        raise staff.missing("Операції вже немає в графіку")
    if start_of(task) <= shop.now:
        raise staff.conflict("Операція вже почалася")
    person = await db.get(Employees, body.employee_id) if body.employee_id else None
    if body.employee_id and (not person or person.plan == "none"):
        raise staff.bad("Виберіть виконавця")
    row = await db.get(WorkPins, task_id)
    if body.employee_id or body.start:
        if not row:
            row = WorkPins(task_id=task_id)
            db.add(row)
        if person and str(person.id) != task["employeeId"]:
            was = next((f"{e['name']} {e['lastname']}".strip() for e in shop.people if e["id"] == task["employeeId"]), "")
            row.author, row.moved_at, row.was = full_name(me), utcnow(), was
            await _tell(db, me, number, f"{task['opName']} · {task['item']}", was, person.user)
        elif row.employee_id and not person:
            row.author = row.moved_at = row.was = None
        row.employee_id, row.start = body.employee_id, body.start
    elif row:
        await db.delete(row)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- settings

def _form(b: Branches, rule: dict[str, Any]) -> dict[str, Any]:
    return {**rule, "branchId": b.id, "branch": b.hours}


@router.get("/production/settings", response_model=SettingsForm)
async def get_settings(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(may_look)):
    """`?branchId=` or the choice in the header; «Усі філії» — the first one with a workshop."""
    scope = await staff.scope_of(db, user, request)
    branches = await staff.all_branches(db)
    b = next((x for x in branches if x.workshop and str(x.id) in scope), branches[0])
    rules = await production.load_rules(db)
    first = next((rules[str(x.id)] for x in branches if str(x.id) in rules), production.RULES)
    return _form(b, rules.get(str(b.id), first))


@router.put("/production/settings", response_model=SettingsForm)
async def put_settings(body: SettingsForm, db: AsyncSession = Depends(get_db), _: Users = Depends(admin_only)):
    b = await db.get(Branches, body.branch_id)
    if not b:
        raise staff.missing("Філію не знайдено")
    staff.check_hours(body.branch)
    if not body.branch.start < body.standard_ready <= body.branch.end:
        raise staff.bad("Час готовності має бути в межах робочого дня")
    row = await db.get(PlanSettings, b.id)
    if not row:
        row = PlanSettings(branch_id=b.id)
        db.add(row)
    for column in production.RULE_COLUMNS.values():
        setattr(row, column, getattr(body, column))
    b.hours = body.branch.model_dump(by_alias=True)
    await db.commit()
    return body


# ---------------------------------------------------------------- operations

@router.get("/work-ops", response_model=list[WorkOp])
async def list_ops(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(may_edit)):
    """The operations the chosen branches can do; «Усі філії» — of all of them."""
    shop = await production.load_shop(db)
    scope = await staff.scope_of(db, user, request)
    own = {o["key"] for b in shop.workshops if b in scope for o in shop.branch_ops(b)[0] if not o.get("absent")}
    return [o for o in shop.ops if o["key"] in own]


@router.put("/work-ops", response_model=list[WorkOp])
async def save_ops(body: list[NormInput], db: AsyncSession = Depends(get_db), _: Users = Depends(may_edit)):
    ops = {o["key"]: o for o in await production.work_ops(db)}
    people = {e.id for e in await staff.all_employees(db)}
    machines = {m.id for m in await production.all_machines(db)}
    for o in body:
        if o.key not in ops:
            raise staff.bad("Операції вже немає")
        if set(o.people) - people or (o.machine_id and o.machine_id not in machines):
            raise staff.bad(f"{ops[o.key]['name']}: оновіть сторінку, дані змінилися")
    for o in body:
        row = await db.get(WorkNorms, o.key)
        if not row:
            row = WorkNorms(key=o.key)
            db.add(row)
        row.setup_min, row.per_hour = o.setup_min, o.per_hour
        row.people = {str(k): v for k, v in o.people.items()}
        if "machine_id" in o.model_fields_set and o.key.startswith("nom:"):
            row.machine_id = o.machine_id
    await db.commit()
    return await production.work_ops(db)
