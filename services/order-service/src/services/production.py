"""«Графік робіт» on the data of the shop: which operations there are, who does them, the queue and the ready time.

The rules are of admin-v2 mocks/production.ts; the plan itself is services/plan.py. A read never writes: `advance`, once a
minute, keeps the plan in `work_tasks`, so that what has begun stays where it was.
"""
import asyncio
import logging
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from functools import cached_property
from typing import Any, Iterable, Optional

from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.equipment import Equipment
from src.models.order import Orders
from src.models.production import PlanSettings, WorkNorms, WorkPins, WorkTasks
from src.models.staff import Branches, Employees
from src.services import nomenclature as nom
from src.services import staff
from src.services.access import aware, full_name, utcnow
from src.services.equipment import all_machines
from src.services.plan import (
    ACTIVE,
    ALL_KINDS,
    LEFT,
    PACK_OP,
    Json,
    Planner,
    build_plan,
    end_of,
    local,
    minute,
    op_minutes,
    promise,
    settle,
    sorted_steps,
    standard_from,
    standard_ready,
    start_of,
)
from src.services.staff import KYIV
from src.services.work_hours import work_intervals

logger = logging.getLogger(__name__)

UNIT = {"sheet": "арк", "m2": "м²", "mp": "м", "pcs": "шт", "op": "оп"}
#: until somebody sets the norm: nobody does the operation, so it cannot be planned
NORM: Json = {"setupMin": 10, "perHour": None, "people": {}}
#: paid before 12:00 — today at 18:00, at least an hour of reserve (Володимир, 27.12.2026)
RULES: Json = {"bufferMin": 60, "cutoff": "12:00", "standardReady": "18:00", "useReserve": False, "backupGainMin": 120}
RULE_COLUMNS = {
    "bufferMin": "buffer_min", "cutoff": "cutoff", "standardReady": "standard_ready", "useReserve": "use_reserve",
    "backupGainMin": "backup_gain_min",
}
# the work has not begun, or it was taken back
BEFORE_WORK = ("calculation", "remind", "pending")


def kyiv(at: datetime) -> datetime:
    """Naive local time: the plan counts in it."""
    return aware(at).astimezone(KYIV).replace(tzinfo=None)


def moment(at: float) -> datetime:
    """A minute of the plan as a moment for the database."""
    return local(at).replace(tzinfo=KYIV).astimezone(utcnow().tzinfo)


# ---------------------------------------------------------------- operations

async def work_ops(db: AsyncSession, machines: Optional[list[Equipment]] = None) -> list[Json]:
    """The operations somebody has to do: options bound to materials, coatings, works, cups; packing."""
    machines = await all_machines(db) if machines is None else machines
    groups, items, nodes = await nom.load_groups(db), await nom.load_items(db), await nom.load_nodes(db)
    norms = {n.key: n for n in (await db.execute(select(WorkNorms))).scalars()}
    by_id = {str(m.id): m for m in machines}
    out: dict[str, Json] = {}

    def put(key: str, kind: str, name: str, unit: str, machine: Optional[Equipment] = None) -> None:
        if key in out:
            return
        n = norms.get(key)
        if n and n.machine_id and key.startswith("nom:"):
            machine = by_id.get(str(n.machine_id))
        out[key] = {
            "key": key, "kind": kind, "name": name, "unit": unit, "machineId": machine and str(machine.id),
            "machineName": machine and (machine.short_name or machine.name),
            "broken": bool(machine and machine.status == "repair"), "isDefault": n is None,
            **({"setupMin": n.setup_min, "perHour": n.per_hour, "people": n.people} if n else NORM),
        }

    # by the tree, so that the list is always in one order
    order = sorted(groups.values(), key=lambda g: (nodes[g.id].position, nodes[g.id].created_at))
    finishing = [g.finishing for g in order] + [i.finishing for i in items if i.finishing]
    for kind in ("print", "cut"):
        for f in finishing:
            for b in f[kind]:
                for mode in b["modes"]:
                    m = by_id.get(b["equipmentId"])
                    o = next((x for x in m.options if x["id"] == mode), None) if m else None
                    # «Приводка за мітками» comes with the cut, it is not a separate operation
                    if not o or (kind == "cut" and o["required"]):
                        continue
                    put(f"eq:{m.id}/{o['id']}", kind, o["name"], m.unit, m)
                    for x in machines:
                        for y in x.options:
                            if x.branch_id != m.branch_id and _same_option(m, o["name"], x, y["name"]):
                                put(f"eq:{x.id}/{y['id']}", kind, y["name"], x.unit, x)
    coats = {c["groupId"] for f in finishing for c in f["coatings"]}
    for g in order:
        own = [i for i in items if i.group_id == g.id]
        name, unit = nodes[g.id].name, UNIT[g.unit]
        if str(g.id) in coats:
            put(f"nom:{g.id}", "coat", name, unit)
        elif any(i.cup for i in own):
            put(f"nom:{g.id}", "print", name, unit)
        elif own and not any(i.sizes or i.roll_widths for i in own) and not g.attributes:
            put(f"nom:{g.id}", "post", name, unit)
    put(PACK_OP, "pack", "Пакування", "замовл")
    return list(out.values())


def _same_option(a: Equipment, option: str, b: Equipment, other: str) -> bool:
    """A machine of another branch can do the same."""
    return option == other and a.unit == b.unit and a.carrier == b.carrier


async def work_minutes(db: AsyncSession, work: Json) -> int:
    """The time of an item by the norms; what has no norm yet does not count."""
    ops = {o["key"]: o for o in await work_ops(db) if not o["isDefault"]}
    return sum(op_minutes(op, qty) for op, qty in sorted_steps(work, ops))


# ---------------------------------------------------------------- the shop at one moment

@dataclass
class Shop:
    at: datetime
    now: float
    branches: list[Branches]
    people: list[Json]
    schedules: dict[str, Json]
    shifts: dict[str, Json]
    machines: list[Equipment]
    ops: list[Json]
    rules: dict[str, Json]
    pins: dict[str, Json]
    # orders of the queue: PlanOrder with `status`, `made` — the branch that makes it, `ready` — lines already made
    orders: list[Json]
    # the plan kept in the base, by branch and order
    tasks: dict[tuple[str, str], list[Json]] = field(default_factory=dict)
    status: dict[str, str] = field(default_factory=dict)

    @cached_property
    def hours(self) -> dict[str, Json]:
        return {str(b.id): b.hours for b in self.branches}

    @cached_property
    def workshops(self) -> list[str]:
        return [str(b.id) for b in self.branches if b.workshop]

    def branch(self, id_: str) -> Branches:
        return next((b for b in self.branches if str(b.id) == id_), self.branches[0])

    def rule(self, branch_id: str) -> Json:
        """A branch without its own rules has those of the first one."""
        return self.rules.get(branch_id) or next((self.rules[b] for b in self.hours if b in self.rules), RULES)

    def intervals(self, e: Json, day: date, branch_id: str) -> list:
        return work_intervals(e, day, self.hours, self.schedules, self.shifts, branch_id)

    def way(self, branch_id: str, made: str) -> int:
        """Minutes to bring a ready order to the branch that hands it over."""
        return 0 if branch_id == made else self.branch(branch_id).transfer_hours * 60

    def branch_ops(self, branch_id: str) -> tuple[list[Json], dict[str, str]]:
        """The operations as one branch does them, and what an operation of another branch is called here.

        An operation without a machine here is `absent`.
        """
        by_id = {str(m.id): m for m in self.machines}
        here = [m for m in self.machines if str(m.branch_id) == branch_id]
        known = {o["key"] for o in self.ops}
        ops: list[Json] = []
        alias: dict[str, str] = {}
        for o in self.ops:
            m = by_id.get(o["machineId"] or "")
            if not m or str(m.branch_id) == branch_id:
                ops.append(o)
                continue
            near = sorted(here, key=lambda x: x.name != m.name)  # the same model first
            if o["key"].startswith("eq:"):
                twins = (f"eq:{x.id}/{y['id']}" for x in near for y in x.options if _same_option(m, o["name"], x, y["name"]))
                if twin := next((k for k in twins if k in known), None):
                    alias[o["key"]] = twin
                else:
                    ops.append({**o, "absent": True})
                continue
            found = (x for x in near if any(_same_option(m, a["name"], x, b["name"]) for a in m.options for b in x.options))
            if x := next(found, None):
                name = x.short_name or x.name
                ops.append({**o, "machineId": str(x.id), "machineName": name, "broken": x.status == "repair"})
            else:
                ops.append({**o, "absent": True})
        return ops, alias

    def plan(self, branch_id: str, skip: Optional[str] = None) -> Json:
        """The plan of one branch: its people, machines, hours and the orders it makes. `skip` — an order out of the queue."""
        ops, alias = self.branch_ops(branch_id)
        kinds = {o["key"]: o["kind"] for o in ops}
        queue, begun = [], []
        for o in self.orders:
            if o["made"] != branch_id or o["number"] == skip:
                continue
            begun += settle(o["status"], self.tasks.get((branch_id, o["number"]), []), self.now, o["ready"])
            left = LEFT.get(o["status"], ALL_KINDS)
            items = []
            for n, i in enumerate(o["items"]):
                steps = [] if n in o["ready"] else [{**s, "op": alias.get(s["op"], s["op"])} for s in i["steps"]]
                items.append({**i, "steps": [s for s in steps if kinds.get(s["op"], "post") in left]})
            queue.append({**o, "items": items, "running": o["status"] == "printing"})
        active = {o["number"] for o in self.orders}
        for (at, number), tasks in self.tasks.items():
            if at == branch_id and number not in active and self.status[number] not in BEFORE_WORK:
                begun += settle(self.status[number], tasks, self.now)
        rule = self.rule(branch_id)
        planner = Planner(
            self.now, self.people, lambda e, day: self.intervals(e, day, branch_id), ops, rule, self.pins, begun,
        )
        out = build_plan(planner, queue, rule["bufferMin"])
        for t in out["tasks"]:
            if moved := self.pins.get(t["id"], {}).get("moved"):
                t["moved"] = moved
        planned = {t["id"] for t in out["tasks"]}
        tasks = [*(t for t in begun if t["id"] not in planned), *out["tasks"]]
        return {**out, "tasks": tasks, "planner": planner, "alias": alias, "ops": ops}

    # ---- the ready time

    def missing(self, branch_id: str, items: list[Json]) -> list[str]:
        """Operations of the items the branch has no machine for."""
        ops, alias = self.branch_ops(branch_id)
        absent = {o["key"]: o["name"] for o in ops if o.get("absent")}
        steps = (alias.get(s["op"], s["op"]) for i in items for s in i["steps"])
        return list(dict.fromkeys(absent[k] for k in steps if k in absent))

    def maker(self, branch_id: str, items: list[Json]) -> str:
        """«Виготовляє» by default: the branch that accepts if it can, else the first one that can."""
        able = [b for b in self.workshops if not self.missing(b, items)]
        if branch_id in able:
            return branch_id
        return able[0] if able else branch_id if branch_id in self.workshops else self.workshops[0]

    def ready(self, branch_id: str, made: str, items: list[Json], number: Optional[str] = None) -> Json:
        """When one branch would have the items ready for the branch that hands them over. The queue does not move.

        An order already in the queue has its own time there, a new one goes after everything.
        """
        plan, rule, hours = self.plan(made), self.rule(made), self.branch(branch_id).hours
        queued = number is not None and any(x["order"] == number for x in [*plan["orders"], *plan["blocked"]])
        if queued:
            tasks = [t for t in plan["tasks"] if t["order"] == number]
            blocked = [b for b in plan["blocked"] if b["order"] == number]
            at = next((o["readyAt"] for o in plan["orders"] if o["order"] == number), None)
            end = None if at is None else minute(datetime.fromisoformat(at))
        else:
            own = [{**i, "steps": [{**s, "op": plan["alias"].get(s["op"], s["op"])} for s in i["steps"]]} for i in items]
            tasks, blocked, end = plan["planner"].add({"number": "new", "client": "", "deadline": None, "items": own})
        ready = None
        if end is not None:
            there = end + self.way(branch_id, made)
            ready = standard_from(there + rule["bufferMin"], rule, hours) if queued else promise(self.now, there, rule, hours)
        return {"readyAt": ready, "end": end, "tasks": tasks, "blocked": blocked, "missing": self.missing(made, items)}

    def standard(self, branch_id: str, made: str) -> float:
        return standard_ready(self.now, self.rule(made), self.branch(branch_id).hours)


def items_of(o: Orders) -> list[Json]:
    """Lines of an order for the plan."""
    out = []
    for i in o.items:
        work = i.work or {}
        out.append({"id": str(i.id), "name": i.name, "steps": work.get("steps") or [], "dryHours": work.get("dryHours") or 0})
    return out


async def load_rules(db: AsyncSession) -> dict[str, Json]:
    rows = (await db.execute(select(PlanSettings))).scalars()
    return {str(r.branch_id): {k: getattr(r, c) for k, c in RULE_COLUMNS.items()} for r in rows}


def _pin(p: WorkPins) -> Json:
    moved = p.author and p.moved_at and {"by": p.author, "at": kyiv(p.moved_at).isoformat(timespec="minutes"), "was": p.was}
    return {"employeeId": p.employee_id and str(p.employee_id), "start": p.start, **({"moved": moved} if moved else {})}


async def load_shop(db: AsyncSession, since: Optional[date] = None) -> Shop:
    """`since` — the first day of the past to show; without it only what is not over yet."""
    now = utcnow()
    branches, machines = await staff.all_branches(db), await all_machines(db)
    way = {b.id: timedelta(hours=b.transfer_hours) for b in branches}
    orders = []
    active = (await db.execute(select(Orders).where(Orders.status.in_(ACTIVE)))).scalars().all()
    for o in active:
        # another branch hands it over: ready earlier by the way
        due = o.finish_at and aware(o.finish_at) - (way[o.branch_id] if o.branch_id != o.production_branch_id else timedelta())
        orders.append({
            "number": o.number, "client": o.payer_name or o.contact_name, "deadline": due and due.isoformat(),
            "dueMin": minute(kyiv(due)) if due else None, "createdAt": aware(o.created_at).isoformat(), "urgent": o.urgent,
            "items": items_of(o), "status": o.status, "made": str(o.production_branch_id),
            "ready": [n for n, i in enumerate(o.items) if i.ready],
        })
    ends = min(now, datetime.combine(since, time(), KYIV)) if since else now
    q = select(WorkTasks, Orders.number, Orders.status).join(Orders, Orders.id == WorkTasks.order_id)
    q = q.where(or_(WorkTasks.order_id.in_([o.id for o in active]), WorkTasks.ends > ends)).order_by(WorkTasks.begins, WorkTasks.id)
    tasks: dict[tuple[str, str], list[Json]] = {}
    status: dict[str, str] = {}
    for row, number, state in (await db.execute(q)).tuples():
        tasks.setdefault((str(row.branch_id), number), []).append(row.task)
        status[number] = state
    pins = (await db.execute(select(WorkPins))).scalars()
    return Shop(
        at=now,
        now=minute(kyiv(now)),
        branches=branches,
        people=[staff.employee_out(e, admin=False).model_dump(mode="json", by_alias=True) for e in await staff.all_employees(db)],
        schedules={s.id: s.rule.model_dump(mode="json", by_alias=True) for s in await staff.all_schedules(db)},
        shifts={
            who: {d: h and h.model_dump(mode="json", by_alias=True) for d, h in days.items()}
            for who, days in (await staff.all_shifts(db)).items()
        },
        machines=machines,
        ops=await work_ops(db, machines),
        rules=await load_rules(db),
        pins={p.task_id: _pin(p) for p in pins},
        orders=orders,
        tasks=tasks,
        status=status,
    )


# ---------------------------------------------------------------- the time of an order

async def ready_by_schedule(db: AsyncSession, o: Orders) -> tuple[Optional[datetime], bool]:
    """When an order not in work yet can be ready if it is paid now: the time to make it, the free machines and people.

    A later time chosen by the manager stays. The second value — the workshop makes it by the standard time, today or
    tomorrow. The schedule may know nothing, no norms or nobody to work: then it is the deadline of the order.
    """
    shop = await load_shop(db)
    # the payment may have already put it into the queue, it must not wait for itself
    shop.orders = [x for x in shop.orders if x["number"] != o.number]
    branch, made = str(o.branch_id), str(o.production_branch_id)
    got = await run_in_threadpool(shop.ready, branch, made, items_of(o))
    nearest = got["readyAt"]
    chosen = kyiv(o.finish_at) if o.finish_at else None
    if chosen and not o.deadline_has_time:
        rule = shop.rule(made)["standardReady"]
        chosen = datetime.combine(chosen.date(), time.fromisoformat(rule) if nearest is None else local(nearest).time())
    best = max((x for x in (chosen, None if nearest is None else local(nearest)) if x), default=None)
    standard = nearest is None or nearest <= shop.standard(branch, made)
    return best and best.replace(tzinfo=KYIV).astimezone(utcnow().tzinfo), standard


async def executors_of(db: AsyncSession, orders: Iterable[Orders]) -> dict[uuid.UUID, dict[uuid.UUID, str]]:
    """Who works on the orders, by the operations that have already begun."""
    ids = [o.id for o in orders]
    out: dict[uuid.UUID, dict[uuid.UUID, str]] = {}
    if ids:
        q = select(WorkTasks.order_id, Employees).join(Employees, Employees.id == WorkTasks.employee_id)
        q = q.where(WorkTasks.order_id.in_(ids), WorkTasks.begins <= utcnow()).order_by(WorkTasks.begins)
        for order_id, e in (await db.execute(q)).tuples():
            out.setdefault(order_id, {})[e.id] = full_name(e.user)
    return out


# ---------------------------------------------------------------- the clock

async def advance(db: AsyncSession) -> None:
    """Writes down the plan of this minute. The next one keeps from it what has begun."""
    # taken back from work: nothing of it was done
    returned = WorkTasks.order_id.in_(select(Orders.id).where(Orders.status.in_(BEFORE_WORK)))
    busy = await db.execute(select(func.count()).select_from(Orders).where(Orders.status.in_(ACTIVE)))
    rest = select(WorkTasks.id).where(or_(WorkTasks.ends > utcnow(), returned)).limit(1)
    if not busy.scalar_one() and not (await db.execute(rest)).first():
        return
    shop = await load_shop(db)
    want: dict[tuple[str, str], Json] = {}
    for b in shop.workshops:
        plan = await run_in_threadpool(shop.plan, b)
        want |= {(t["id"], b): t for t in plan["tasks"]}
    numbers = {number for _, number in shop.tasks} | {o["number"] for o in shop.orders}
    ids = dict((await db.execute(select(Orders.number, Orders.id).where(Orders.number.in_(numbers)))).tuples().all())
    mine = WorkTasks.order_id.in_([ids[o["number"]] for o in shop.orders])
    q = select(WorkTasks).where(or_(mine, returned, WorkTasks.ends > shop.at))
    for row in (await db.execute(q)).scalars():
        t = want.pop((row.id, str(row.branch_id)), None)
        if t is None:
            await db.delete(row)
        elif t != row.task:
            _write(row, t)
    for (id_, b), t in want.items():
        db.add(_write(WorkTasks(id=id_, branch_id=uuid.UUID(b), order_id=ids[t["order"]]), t))
    await db.commit()


def _write(row: WorkTasks, t: Json) -> WorkTasks:
    row.task, row.employee_id = t, uuid.UUID(t["employeeId"])
    row.begins, row.ends = moment(start_of(t)), moment(end_of(t))
    return row


async def follow_clock(sessions: Any, every: float = 60) -> None:
    """Runs beside the server."""
    while True:
        try:
            async with sessions() as db:
                await advance(db)
        except Exception:  # the next minute counts the same again
            logger.exception("The plan of the workshop is not saved")
        await asyncio.sleep(every)

