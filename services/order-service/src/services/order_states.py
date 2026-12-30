"""States of an order; the same as admin-v2 lib/status.ts."""
from typing import Optional

LABEL = {
    "calculation": "Розрахунок",
    "remind": "Нагадати",
    "pending": "Очікує",
    "paid": "Оплачено",
    "execution": "В роботі",
    "printing": "Друк",
    "printed": "Надруковано",
    "postprint": "Післядрук",
    "done": "Готово",
    "waiting_delivery": "Очікує доставки",
    "shipped": "Відправлено",
    "successful": "Успішно",
    "canceled": "Скасовано",
    "returned": "Повернено",
}
STATUSES = tuple(LABEL)
QUOTES = ("calculation", "remind")
DEAD = ("canceled", "returned")
FINAL = ("successful", "canceled", "returned", "shipped")
# before the work starts the items and the requisites may be changed
EDITABLE = ("calculation", "remind", "pending", "paid")

NEXT: dict[str, tuple[str, ...]] = {
    "calculation": ("remind", "pending"),
    "remind": ("calculation", "pending"),
    "pending": ("paid", "execution"),
    "paid": ("execution",),
    "execution": ("printing",),
    "printing": ("printed",),
    "printed": ("postprint", "done"),
    "postprint": ("done",),
    "done": ("waiting_delivery", "shipped", "successful"),
    "waiting_delivery": ("shipped", "successful"),
    "shipped": ("successful", "returned"),
    "successful": ("returned",),
    "canceled": (),
    "returned": (),
}
# what a worker may do in the journal (from, to) and in the document; the admin and the manager — everything
JOURNAL = {
    "prepress": (("paid", "execution", "printing"), ("execution", "printing", "printed")),
    "postpress": (("printed", "postprint"), ("postprint", "done")),
}
DOCUMENT = {
    "prepress": ("execution", "printing", "printed"),
    "postpress": ("printed", "postprint", "done", "waiting_delivery"),
}
LIFECYCLE = ("calculation", "pending", "paid", "execution", "printing", "printed", "postprint", "done", "successful")
_SIDE = {"remind": 0, "waiting_delivery": 7, "shipped": 7, "canceled": -1, "returned": -1}


def stage(status: str) -> int:
    """The place on the stepper of the document."""
    return _SIDE[status] if status in _SIDE else LIFECYCLE.index(status)


NO_MONEY = "Немає оплати (публічна оферта)"


def _unpaid_start(status: str, to: str, paid: bool) -> bool:
    return not paid and stage(to) >= stage("execution") > stage(status)


def journal_move(role: str, status: str, to: str, paid: bool) -> bool:
    """One step from the journal; a cancel is a move too. An unpaid order does not start: contracts come later."""
    if status == to:
        return False
    if role in JOURNAL:
        before, after = JOURNAL[role]
        if status not in before or to not in after:
            return False
    if to == "canceled":
        # on the press each order is asked how much material is gone (services/stock.py::write_off_canceled)
        return status not in FINAL and not stage("printing") <= stage(status) < stage("done")
    return to in NEXT[status] and not _unpaid_start(status, to, paid)


def document_refusal(role: str, status: str, to: str, paid: bool) -> Optional[str]:
    """Why the document cannot go to this stage: any earlier or later one may be chosen. A cancel is not asked here.

    The imposition is not required to print: the server has none until its step.
    """
    if stage(status) < 0 or to not in LIFECYCLE or stage(to) == stage(status):
        return "Перехід недоступний"
    allowed = DOCUMENT.get(role)
    if allowed and (status not in allowed or to not in allowed):
        return "Недоступно для вашої ролі"
    return NO_MONEY if _unpaid_start(status, to, paid) else None
