"""The plan of the workshop: plain functions over dicts of the API, without the database.

Port of admin-v2 features/production/model/plan.ts, checked against it by tests/data/plan_vectors.json. Every operation
takes one person and, if it has one, one machine. Orders go by urgency and deadline; an operation takes the first free
time that fits, so small jobs fill the gaps. It does not cross lunch or the end of the day, unless it is longer than any
working piece. Print → lamination → pause for drying → the rest; packing — after all items. Drying runs at night too.

Time is local (Kyiv), in whole minutes from 1970-01-01T00:00, so a day is always 1440.
"""
import math
from collections.abc import Callable, Iterable
from datetime import date, datetime, timedelta
from typing import Any, Optional

from src.services.work_hours import Interval, subtract, to_min

Json = dict[str, Any]

STEP_MIN = 10
PACK_OP = "pack"
HORIZON_DAYS = 90
DAY = 1440
ORDER = {"print": 0, "coat": 1, "cut": 2, "post": 3, "pack": 4}
ZERO = date(1970, 1, 1).toordinal()

# paid and in work: what takes the time of the workshop
ACTIVE = ("paid", "execution", "printing", "printed", "postprint")
LEFT = {"printed": ("coat", "cut", "post", "pack"), "postprint": ("cut", "post", "pack")}
ALL_KINDS = tuple(ORDER)


# ---------------------------------------------------------------- time

def day_start(day: date) -> int:
    return (day.toordinal() - ZERO) * DAY


def day_of(at: float) -> date:
    return date.fromordinal(int(at // DAY) + ZERO)


def minute(at: datetime) -> float:
    """A naive local time as minutes; the seconds are kept as a fraction."""
    return day_start(at.date()) + at.hour * 60 + at.minute + at.second / 60


def local(at: float) -> datetime:
    return datetime.combine(day_of(at), datetime.min.time()) + timedelta(minutes=int(at % DAY))


def iso(at: float) -> str:
    return local(at).isoformat(timespec="minutes")


def parse(text: str) -> int:
    return int(minute(datetime.fromisoformat(text)))


def ceil_step(at: float) -> int:
    return math.ceil(at / STEP_MIN) * STEP_MIN


# ---------------------------------------------------------------- operations

def op_minutes(op: Json, qty: float) -> int:
    """norm: preparation + quantity ÷ speed, up to 10 minutes"""
    m = op["setupMin"] + (qty / op["perHour"] * 60 if op["perHour"] else 0)
    return max(STEP_MIN, math.ceil(m / STEP_MIN - 1e-9) * STEP_MIN)


def sorted_steps(item: Json, ops: dict[str, Json]) -> list[tuple[Json, float]]:
    """The operations of an item in the order of work; the same operation (cover and block) is one."""
    total: dict[str, float] = {}
    for s in item["steps"]:
        if s["qty"] > 0 and s["op"] in ops:
            total[s["op"]] = total.get(s["op"], 0) + s["qty"]
    return sorted(((ops[k], q) for k, q in total.items()), key=lambda x: ORDER[x[0]["kind"]])


def start_of(task: Json) -> int:
    return parse(task["segments"][0]["start"])


def end_of(task: Json) -> int:
    return parse(task["segments"][-1]["end"])


def _cut(free: list[Interval], parts: Iterable[Interval]) -> list[Interval]:
    for p in parts:
        free = subtract(free, p)
    return free


class Planner:
    """`people` — employees with `plan`; `hours(person, day)` — their working intervals of a day, minutes from midnight."""

    def __init__(
        self, now: float, people: list[Json], hours: Callable[[Json, date], list[Interval]], ops: Iterable[Json],
        settings: Json, pins: Optional[dict[str, Json]] = None, started: Iterable[Json] = (),
    ):
        self.people, self.settings, self.pins = people, settings, pins or {}
        self.ops = {o["key"]: o for o in ops}
        self.started = {t["id"]: t for t in started}
        self.start = ceil_step(now)
        self.load: dict[str, int] = {}
        self.machines: dict[str, list[Interval]] = {}
        self.free: dict[str, list[Interval]] = {}
        first = day_of(now)
        for e in people:
            mine = []
            for i in range(HORIZON_DAYS + 1):
                day = first + timedelta(days=i)
                at = day_start(day)
                mine += [(max(at + a, self.start), at + b) for a, b in hours(e, day) if at + b > self.start]
            self.free[e["id"]] = mine
        for t in self.started.values():
            parts = [(parse(s["start"]), parse(s["end"])) for s in t["segments"]]
            self._take(t["employeeId"], t["machineId"], parts)

    def _take(self, who: str, machine: Optional[str], parts: list[Interval]) -> None:
        self.free[who] = _cut(self.free.get(who, []), parts)
        self.load[who] = self.load.get(who, 0) + sum(b - a for a, b in parts)
        if machine:
            self.machines.setdefault(machine, []).extend(parts)

    def _slot(self, who: str, machine: Optional[str], minutes: int, after: float) -> Optional[list[Interval]]:
        """The first time the person and the machine are both free."""
        free = [(max(a, after), b) for a, b in self.free.get(who, []) if b > after]
        longest = max((b - a for a, b in free), default=0)
        free = _cut(free, self.machines.get(machine, []) if machine else [])
        if minutes <= longest:
            return next(([(a, a + minutes)] for a, b in free if b - a >= minutes), None)
        parts, left = [], minutes
        for a, b in free:
            took = min(left, b - a)
            parts.append((a, a + took))
            left -= took
            if not left:
                return parts
        return None

    def _assign(self, op: Json, minutes: int, after: float, pin: Optional[Json]) -> Optional[tuple[str, list[Interval]]]:
        """Who does it and when; None — nobody can."""
        pin = pin or {}
        since = max(after, parse(pin["start"]) if pin.get("start") else 0)

        def best(people: list[Json]) -> Optional[tuple[str, list[Interval]]]:
            out = None
            # of two who finish at the same time — the one with less work
            for e in sorted(people, key=lambda x: self.load.get(x["id"], 0)):
                parts = self._slot(e["id"], op["machineId"], minutes, since)
                if parts and (out is None or parts[-1][1] < out[1][-1][1]):
                    out = (e["id"], parts)
            return out

        pinned = [e for e in self.people if e["id"] == pin.get("employeeId")]
        if pinned:
            return best(pinned)
        able = [e for e in self.people if e["plan"] == "main" or (e["plan"] == "reserve" and self.settings["useReserve"])]
        main = best([e for e in able if op["people"].get(e["id"]) == "main"])
        backup = best([e for e in able if op["people"].get(e["id"]) == "backup"])
        if not main or not backup:
            return main or backup
        return backup if main[1][-1][1] - backup[1][-1][1] >= self.settings["backupGainMin"] else main

    def add(self, order: Json) -> tuple[list[Json], list[Json], Optional[int]]:
        """Places the operations of one order: tasks, what cannot be planned, the ready time."""
        tasks: list[Json] = []
        blocked: list[Json] = []

        def place(id_: str, item: str, op: Json, qty: float, after: float) -> Optional[float]:
            if was := self.started.get(id_):
                tasks.append(was)
                return max(after, end_of(was))
            minutes, pin = op_minutes(op, qty), self.pins.get(id_)
            absent = op.get("absent")
            got = None if op["broken"] or absent else self._assign(op, minutes, after, pin)
            if not got:
                why = "Немає обладнання у філії" if absent else f"{op['machineName']} у ремонті" if op["broken"] else "Немає виконавця"
                blocked.append({"order": order["number"], "item": item, "opName": op["name"], "reason": why})
                return None
            who, parts = got
            self._take(who, op["machineId"], parts)
            tasks.append({
                "id": id_, "order": order["number"], "client": order["client"], "deadline": order["deadline"], "item": item,
                "op": op["key"], "opName": op["name"], "kind": op["kind"], "machineId": op["machineId"],
                "machineName": op["machineName"], "qty": qty, "unit": op["unit"], "employeeId": who,
                "segments": [{"start": iso(a), "end": iso(b)} for a, b in parts], "minutes": minutes, "pinned": bool(pin),
            })
            return parts[-1][1]

        ready: float = self.start
        for n, item in enumerate(order["items"]):
            at: Optional[float] = self.start
            wet = False
            dry = math.ceil(item["dryHours"] * 60)
            for op, qty in sorted_steps(item, self.ops):
                first = ORDER[op["kind"]] <= ORDER["coat"]
                if not first and wet:
                    at, wet = at + dry, False
                at = place(f"{order['number']}:{n}:{op['key']}", item["name"], op, qty, at)
                if at is None:
                    break
                wet = wet or first
            # nothing to do after drying, but it cannot be packed wet
            if at is not None:
                ready = max(ready, at + dry if wet else at)
        if blocked:
            return tasks, blocked, None
        pack = self.ops.get(PACK_OP)
        end = place(f"{order['number']}:{PACK_OP}", "", pack, 1, ready) if pack and any(i["steps"] for i in order["items"]) else ready
        return tasks, blocked, None if end is None else int(end)


def build_plan(planner: Planner, orders: list[Json], buffer_min: int) -> Json:
    """`dueMin` of an order — its deadline in minutes; `running` — being printed at the moment, so nothing goes before it."""

    def place_in_queue(o: Json) -> tuple:
        pinned = any(k.startswith(f"{o['number']}:") for k in planner.pins)
        due = math.inf if o["dueMin"] is None else o["dueMin"]
        return not o.get("running"), not pinned, not o["urgent"], due, o["createdAt"]

    out: Json = {"tasks": [], "orders": [], "blocked": []}
    for o in sorted(orders, key=place_in_queue):
        tasks, blocked, ready = planner.add(o)
        out["tasks"] += tasks
        out["blocked"] += blocked
        if ready is not None:
            over = -math.inf if o["dueMin"] is None else round(ready - o["dueMin"])
            out["orders"].append({
                "order": o["number"], "client": o["client"], "readyAt": iso(ready), "deadline": o["deadline"],
                "lateMin": max(0, over), "tight": -buffer_min < over <= 0,
            })
    return out


# ---------------------------------------------------------------- what has begun

def _trim(task: Json, now: int) -> list[Json]:
    """The part of a task before now: it was finished earlier than planned."""
    parts = [(parse(s["start"]), min(parse(s["end"]), now)) for s in task["segments"]]
    parts = [(a, b) for a, b in parts if b > a]
    if not parts:
        return []
    if parts[-1][1] == end_of(task):
        return [task]
    return [{**task, "segments": [{"start": iso(a), "end": iso(b)} for a, b in parts], "minutes": sum(b - a for a, b in parts)}]


def settle(status: str, tasks: list[Json], now: float, ready_items: Iterable[int] = ()) -> list[Json]:
    """What of the plan made earlier has really begun. The rest is planned again.

    An operation begins and ends by the clock, but the state of the order is stronger. Not «Друк» yet when the time of
    the print is over: nobody has printed, everything is still ahead. «Друк»: the work after the last print is ahead.
    «Надруковано» and later: what is behind has ended by now. An order that is not «Готово» is not packed.
    """
    begun = [t for t in tasks if start_of(t) <= now]
    at = int(now)
    if status not in ACTIVE:
        return [x for t in begun for x in _trim(t, at)]
    begun = [t for t in begun if t["kind"] != "pack" or end_of(t) > now]
    over = [t for t in begun if t["kind"] == "print" and end_of(t) <= now]
    if status in ("paid", "execution") and over:
        return []
    if status == "printing" and over:
        last = max(over, key=end_of)["id"].split(":")[1]
        begun = [t for t in begun if t["kind"] == "print" or (t["kind"] != "pack" and t["id"].split(":")[1] != last)]
    left, done = LEFT.get(status, ALL_KINDS), {str(n) for n in ready_items}

    def behind(t: Json) -> bool:
        return t["kind"] not in left or t["id"].split(":")[1] in done

    return [x for t in begun for x in (_trim(t, at) if behind(t) else [t])]


# ---------------------------------------------------------------- the promised time

def standard_from(after: float, settings: Json, branch: Json) -> float:
    """«Стандартний час готовності» of the first working day that is not earlier than `after`."""
    for i in range(HORIZON_DAYS + 1):
        day = day_of(after) + timedelta(days=i)
        at = day_start(day) + to_min(settings["standardReady"])
        if day.isoweekday() in branch["days"] and at >= after:
            return at
    return after


def standard_ready(paid_at: float, settings: Json, branch: Json) -> float:
    """By payment alone: paid before the cut-off — today, later — the next working day."""
    today = day_of(paid_at)
    same = today.isoweekday() in branch["days"] and paid_at <= day_start(today) + to_min(settings["cutoff"])
    return standard_from(paid_at if same else day_start(today) + DAY, settings, branch)


def promise(paid_at: float, work_end: float, settings: Json, branch: Json) -> float:
    """What can be promised: the standard time of the first day by which the work ends with the reserve."""
    return standard_from(max(standard_ready(paid_at, settings, branch), work_end + settings["bufferMin"]), settings, branch)
