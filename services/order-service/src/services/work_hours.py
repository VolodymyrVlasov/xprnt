"""Working time of people and «Розподілити порівну».

Port of admin-v2 features/production/model/calendar.ts and shifts.ts, checked against it by
tests/data/distribute_vectors.json. Plain functions over dicts of the API (camelCase), minutes from midnight.
"""
from datetime import date, timedelta
from typing import Callable, Optional

Interval = tuple[int, int]

STEP = 30
HOURS_WEIGHT = 1.5
DAY_WEIGHT = 120
COVERED_DAY = 40  # a day with somebody is better than two people on one day
TRIP = 60  # without equal days: the price of one more trip


def to_min(t: str) -> int:
    return int(t[:2]) * 60 + int(t[3:5])


def to_hhmm(m: int) -> str:
    return f"{m // 60:02d}:{m % 60:02d}"


def rule_hours(rule: dict, day: date) -> Optional[dict]:
    """Hours of a repeating schedule on a day; None — a day off."""
    start = date.fromisoformat(rule["from"])
    n = (day - start).days
    if rule["type"] == "weekly":
        weeks = rule["weeks"]
        if not weeks:
            return None
        week = weeks[((n + start.isoweekday() - 1) // 7) % len(weeks)]
        return week.get(str(day.isoweekday()))
    size = rule["on"] + rule["off"]
    if size <= 0:
        return None
    return {"start": rule["start"], "end": rule["end"]} if n % size < rule["on"] else None


def subtract(parts: list[Interval], cut: Interval) -> list[Interval]:
    a, b = cut
    out: list[Interval] = []
    for x, y in parts:
        # no lunch does not divide the day
        if b <= x or a >= y or a == b:
            out.append((x, y))
        else:
            out.extend((p, q) for p, q in ((x, a), (b, y)) if q > p)
    return out


def length(parts: list[Interval]) -> int:
    return sum(b - a for a, b in parts)


def is_absent(e: dict, day: date) -> bool:
    d = day.isoformat()
    return any(a["from"] <= d <= a["to"] for a in e["absences"])


def shift_of(e: dict, day: date, hours: dict, schedules: dict[str, dict], shifts: dict[str, dict]) -> Optional[dict]:
    """{start, end, branchId} of a day: set by hand, else by the schedule in the main branch. `hours` — of the main branch."""
    if is_absent(e, day):
        return None
    own = shifts.get(e["id"], {})
    d = day.isoformat()
    if d in own:
        return {**own[d], "branchId": own[d].get("branchId") or e["branchId"]} if own[d] else None
    rule = schedules.get(e["scheduleId"] or "")
    h = rule_hours(rule, day) if rule and day.isoweekday() in hours["days"] else None
    return h and {**h, "branchId": e["branchId"]}


def shift_branch(e: dict, day: date, hours: dict, schedules: dict[str, dict], shifts: dict[str, dict]) -> Optional[str]:
    """Id of the branch the person works in on a day; None — does not work."""
    h = shift_of(e, day, hours, schedules, shifts)
    return h and h["branchId"]


def work_intervals(
    e: dict, day: date, branches: dict[str, dict], schedules: dict[str, dict], shifts: dict[str, dict], branch_id: str
) -> list[Interval]:
    """Working time in one branch: the shift inside its hours, without lunch. `branches` — hours by id."""
    h = shift_of(e, day, branches[e["branchId"]], schedules, shifts)
    if not h or h["branchId"] != branch_id:
        return []
    b = branches[branch_id]
    start, end = max(to_min(h["start"]), to_min(b["start"])), min(to_min(h["end"]), to_min(b["end"]))
    lunch = to_min(b["lunchStart"])
    return subtract([(start, end)], (lunch, lunch + b["lunchMinutes"])) if end > start else []


def free_window(e: dict, day: date, branch: dict) -> Optional[Interval]:
    """When a person could work: the hours of the branch minus the other job with the way. The longest piece."""
    if is_absent(e, day) or day.isoweekday() not in branch["days"]:
        return None
    free: list[Interval] = [(to_min(branch["start"]), to_min(branch["end"]))]
    other = e["otherJob"]
    busy = other and rule_hours(other["rule"], day)
    if busy:
        free = subtract(free, (to_min(busy["start"]) - other["travelMin"], to_min(busy["end"]) + other["travelMin"]))
    return max(free, key=lambda p: p[1] - p[0], default=None)


def distribute(people: list[dict], branch: dict, inp: dict, busy: Callable[[dict, date], bool]) -> dict:
    """Shifts of people who also work elsewhere. Aims by weight: equal hours, equal days, no empty days."""
    span = (inp["to"] - inp["from"]).days
    days = [d for i in range(span + 1) if (d := inp["from"] + timedelta(days=i)).isoweekday() in branch["days"]]
    lunch = (to_min(branch["lunchStart"]), to_min(branch["lunchStart"]) + branch["lunchMinutes"])
    least, limit = inp["minShiftMin"], inp["maxWeekMin"]

    def net(at: Interval) -> int:
        return length(subtract([at], lunch))

    # ---- what each day may look like: a list of (person, interval)
    options: list[list[list[tuple[int, Interval]]]] = []
    for day in days:
        free: list[tuple[int, Interval]] = []
        for who, e in enumerate(people):
            at = None if busy(e, day) else free_window(e, day, branch)
            if not at:
                continue
            size = at[1] - at[0]
            sizes = [size]
            for x in (least, least + 60, least + 120):
                sizes += [x, x + branch["lunchMinutes"]]
            parts = [p for x in sizes if x <= size for p in ((at[0], at[0] + x), (at[1] - x, at[1]))]
            free += [(who, p) for p in dict.fromkeys(parts) if net(p) >= least]
        out: list[list[tuple[int, Interval]]] = [[], *([x] for x in free)]
        out += [[a, b] for a in free for b in free if a[0] != b[0] and a[1][1] <= b[1][0]]
        options.append(out)

    weeks = [d.isocalendar()[:2] for d in days]
    plan: list[list[tuple[int, Interval]]] = [[] for _ in days]

    # running sums, so that a change of a day costs a few additions
    minutes = [0] * len(people)
    count = [0] * len(people)
    week: dict[tuple, int] = {}
    covered = 0
    nets: dict[Interval, int] = {at: net(at) for day_options in options for o in day_options for _, at in o}

    def put(i: int, d: list[tuple[int, Interval]]) -> None:
        nonlocal covered
        for sign, items in ((-1, plan[i]), (1, d)):
            for who, at in items:
                if at not in nets:
                    nets[at] = net(at)
                m = sign * nets[at]
                minutes[who] += m
                count[who] += sign
                if limit is not None:
                    key = (who, weeks[i])
                    week[key] = week.get(key, 0) + m
            covered += sign * bool(items)
        plan[i] = d

    def spread(x: list[int]) -> int:
        return max(x) - min(x) if x else 0

    def score() -> float:
        trips = DAY_WEIGHT * spread(count) if inp["equalDays"] else TRIP * sum(count)
        over = 0 if limit is None else sum(max(0, m - limit) for m in week.values())
        return sum(minutes) - HOURS_WEIGHT * spread(minutes) + COVERED_DAY * covered - trips - 10 * over

    best = score()

    def attempt(*changes: tuple[int, list]) -> bool:
        nonlocal best
        was = [(i, plan[i]) for i, _ in changes]
        for i, d in changes:
            put(i, d)
        s = score()
        if s > best + 1e-6:
            best = s
            return True
        for i, d in was:
            put(i, d)
        return False

    # ---- improve one day, then two days at once, while it helps
    again = True
    while again:
        again = False
        for i in range(len(days)):
            for o in options[i]:
                again = attempt((i, o)) or again
        if again:
            continue
        for i in range(len(days)):
            for j in range(i + 1, len(days)):
                for a in options[i]:
                    for b in options[j]:
                        again = attempt((i, a), (j, b)) or again

    # ---- the rest of the difference: later start or earlier end of the longest shifts
    for _ in range(1000):
        if spread(minutes) < STEP:
            break
        before = spread(minutes)
        most = minutes.index(max(minutes))
        longest = [(i, k) for i, d in enumerate(plan) for k, (who, at) in enumerate(d) if who == most and net(at) - STEP >= least]
        if not longest:
            break
        i, k = max(longest, key=lambda x: net(plan[x[0]][x[1]][1]))
        start, end = plan[i][k][1]
        # the part next to the shift of the other person stays joined to it
        first = len(plan[i]) > 1 and k == 0
        at = (start + STEP, end) if first or start > lunch[0] else (start, end - STEP)
        old = plan[i]
        put(i, [(who, at) if n == k else (who, x) for n, (who, x) in enumerate(old)])
        if spread(minutes) >= before:
            put(i, old)
            break

    shifts: dict[str, dict] = {}
    for who, e in enumerate(people):
        own: dict[str, Optional[dict]] = {}
        for i, d in enumerate(days):
            if busy(e, d):
                continue
            at = next((a for w, a in plan[i] if w == who), None)
            own[d.isoformat()] = at and {"start": to_hhmm(at[0]), "end": to_hhmm(at[1])}
        shifts[e["id"]] = own
    return {
        "shifts": shifts,
        "totals": {people[i]["id"]: {"days": count[i], "minutes": minutes[i]} for i in range(len(people))},
        "empty": [d.isoformat() for i, d in enumerate(days) if not plan[i]],
    }
