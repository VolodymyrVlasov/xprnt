"""States of an order; the same as admin-v2 lib/status.ts."""
from typing import Any, Iterable, Optional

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


NOT_YOURS = "Недоступно для вашої ролі"
NO_MONEY = "Немає оплати (публічна оферта)"
THROUGH_MERGED = "Оплата через зведене замовлення"


def _money_stop(role: str, status: str, to: str, block: Any, merged: bool) -> Optional[str]:
    """`block` — why it does not start unpaid (terms.py), None — it may; `merged` — it waits for the money of its super-order."""
    if merged and to == "paid":
        return THROUGH_MERGED
    if block and stage(to) >= stage("execution") > stage(status) and not (block.admin_may and role == "admin"):
        return block.text
    return None


def _print_stop(role: str, status: str, to: str, unready: Optional[str]) -> Optional[str]:
    """`unready` — what the preflight or the imposition has not finished (prepress.py); the admin may print anyway."""
    if unready and stage(to) >= stage("printing") > stage(status) and role != "admin":
        return unready
    return None


def _journal_move(role: str, status: str, to: str, block: Any, merged: bool, unready: Optional[str] = None) -> bool:
    """One step from the journal; a cancel is a move too."""
    if status == to:
        return False
    if role in JOURNAL:
        before, after = JOURNAL[role]
        if status not in before or to not in after:
            return False
    if to == "canceled":
        # on the press each order is asked how much material is gone (services/stock.py::write_off_canceled)
        return status not in FINAL and not stage("printing") <= stage(status) < stage("done")
    return to in NEXT[status] and not _money_stop(role, status, to, block, merged) and not _print_stop(role, status, to, unready)


def _document_refusal(role: str, status: str, to: str, block: Any, merged: bool, unready: Optional[str] = None) -> Optional[str]:
    """Why the document cannot go to this stage: any earlier or later one may be chosen. A cancel is not asked here.
    """
    if stage(status) < 0 or to not in LIFECYCLE or stage(to) == stage(status):
        return "Перехід недоступний"
    allowed = DOCUMENT.get(role)
    if allowed and (status not in allowed or to not in allowed):
        return NOT_YOURS
    return _money_stop(role, status, to, block, merged) or _print_stop(role, status, to, unready)


def journal_move(roles: Iterable[str], status: str, to: str, block: Any, merged: bool, unready: Optional[str] = None) -> bool:
    """Any right of the person is enough."""
    return any(_journal_move(r, status, to, block, merged, unready) for r in roles)


def document_refusal(roles: Iterable[str], status: str, to: str, block: Any, merged: bool, unready: Optional[str] = None) -> Optional[str]:
    """None — some right of the person allows it; else the reason of the right that is closest to it."""
    refusals = [_document_refusal(r, status, to, block, merged, unready) for r in roles]
    return None if None in refusals else next((x for x in refusals if x != NOT_YOURS), refusals[0])
