"""The plan of the workshop: the same as in the admin panel, and what the state of an order says about the work."""
import json
from datetime import datetime
from pathlib import Path

import pytest

from src.services.plan import Planner, build_plan, iso, minute, promise, settle, standard_ready
from src.services.work_hours import work_intervals

VECTORS = json.loads((Path(__file__).parent / "data" / "plan_vectors.json").read_text())


@pytest.mark.parametrize("case", VECTORS["cases"])
def test_plan_as_in_the_admin_panel(case):
    branch, schedules = VECTORS["branch"], {s["id"]: s["rule"] for s in VECTORS["schedules"]}
    at = lambda text: minute(datetime.fromisoformat(text))  # noqa: E731

    def hours(e, day):
        return work_intervals(e, day, {branch["id"]: branch["hours"]}, schedules, VECTORS["shifts"], branch["id"])

    now, rule = at(case["now"]), case["settings"]
    planner = Planner(now, VECTORS["people"], hours, case["ops"], rule, case["pins"], case["started"])
    orders = [{**o, "dueMin": o["deadline"] and at(o["deadline"])} for o in case["orders"]]
    plan = build_plan(planner, orders, rule["bufferMin"])
    tasks = [[t["id"], t["employeeId"], t["minutes"], [[s["start"], s["end"]] for s in t["segments"]]] for t in plan["tasks"]]
    assert tasks == case["tasks"]
    assert [[o["order"], o["readyAt"], o["lateMin"], o["tight"]] for o in plan["orders"]] == case["ready"]
    assert plan["blocked"] == case["blocked"]
    _, _, end = planner.add({**orders[0], "number": "new"})
    assert (end and iso(end)) == case["extra"]
    assert iso(standard_ready(now, rule, branch["hours"])) == case["standard"]
    assert (end and iso(promise(now, end, rule, branch["hours"]))) == case["promise"]


def task(id_: str, kind: str, start: str, end: str) -> dict:
    return {"id": id_, "kind": kind, "segments": [{"start": f"2026-11-25T{start}", "end": f"2026-11-25T{end}"}], "minutes": 0}


def test_state_of_the_order_is_stronger_than_the_clock():
    now = minute(datetime(2026, 11, 25, 13, 0, 30))
    plan = [
        task("O:0:a", "print", "10:00", "11:00"), task("O:0:c", "cut", "11:00", "12:00"), task("O:1:a", "print", "11:00", "12:30"),
        task("O:1:c", "cut", "12:30", "13:30"), task("O:pack", "pack", "13:30", "13:40"),
    ]
    begun = lambda status, *ready: [(t["id"], t["segments"][-1]["end"][11:]) for t in settle(status, plan, now, ready)]  # noqa: E731
    # the print is over by the plan, but nobody has marked it: all the work is ahead
    assert begun("execution") == []
    # being printed: what follows the last print has not begun
    assert begun("printing") == [("O:0:a", "11:00"), ("O:0:c", "12:00"), ("O:1:a", "12:30")]
    assert begun("printed") == [("O:0:a", "11:00"), ("O:0:c", "12:00"), ("O:1:a", "12:30"), ("O:1:c", "13:30")]
    # made earlier than planned: the person is free now
    assert begun("done")[-1] == ("O:1:c", "13:00") == begun("printed", 1)[-1]
    # by the clock it is packed, by the state it is not: packing is still ahead
    assert settle("postprint", [task("O:pack", "pack", "12:00", "12:10")], now) == []
    # the print goes on
    assert len(settle("execution", [task("O:0:a", "print", "12:30", "15:00")], now)) == 1
