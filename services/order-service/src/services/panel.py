"""Rules of «Друк», «Повідомлення» and «Знижки»; the same as admin-v2 features/settings/model.ts."""
import re

from sqlalchemy.ext.asyncio import AsyncSession

from src.models.module import PanelSettings
from src.schemas.panel import DiscountSettings, MessageSettings, PrintInput, PrintSettings
from src.services.modules import DEFAULT
from src.services.staff import bad

# label, papers (any of them is enough), may be printed without a window
FORMS: dict[str, tuple[str, set[str], bool]] = {
    "invoice": ("Рахунок-фактура", {"a4"}, True),
    "waybill": ("Видаткова накладна", {"a4"}, True),
    "ttn": ("Товарно-транспортна накладна", {"a4"}, False),
    "reconciliation": ("Акт звірки", {"a4"}, True),
    "label": ("Маркування замовлення", {"label60x40", "label80x80"}, True),
    "marking100": ("Маркування Нової Пошти", {"label100x100"}, True),
    "receipt": ("Фіскальний чек", {"roll58"}, True),
}
MAX_COPIES = 9
ANY = {"auto", "manual", "off"}
EVENTS: dict[str, tuple[str, set[str]]] = {
    "accepted": ("Підтвердження й оплата", {"manual", "off"}),
    "paid": ("Оплату отримано", {"auto", "off"}),
    "readyPickup": ("Готове, самовивіз", ANY),
    "readyDelivery": ("Готове, доставка", ANY),
    "shipped": ("Відправлено", ANY),
    "canceled": ("Скасовано", ANY),
}
VARS = {"client", "order", "sum", "ready", "address", "hours", "map"}
ONLY = {"accepted": {"items", "delivery", "pay"}, "shipped": {"ttn"}}


async def _saved(db: AsyncSession, key: str) -> dict | None:
    row = await db.get(PanelSettings, key)
    return row.value if row else None


async def _save(db: AsyncSession, key: str, value: dict) -> None:
    row = await db.get(PanelSettings, key)
    if row:
        row.value = value
    else:
        db.add(PanelSettings(key=key, value=value))
    await db.commit()


# ---------------------------------------------------------------- printing

def print_error(s: PrintInput, agent: bool) -> str | None:
    names: set[str] = set()
    for p in s.printers:
        if not p.name:
            return "Вкажіть назву принтера"
        if p.name.lower() in names:
            return "Принтер з такою назвою вже є"
        names.add(p.name.lower())
        if not p.papers:
            return "Виберіть папір"
    printers = {p.id: p for p in s.printers}
    if len(printers) != len(s.printers) or set(s.forms) != set(FORMS):
        return "Налаштування друку неповні: оновіть сторінку"
    for key, (label, papers, quiet) in FORMS.items():
        f = s.forms[key]
        p = printers.get(f.printer_id or "")
        if f.printer_id and not p:
            return f"{label}: принтера немає"
        if p and not papers & set(p.papers):
            return f"{label}: принтер «{p.name}» не друкує на такому папері"
        if not 1 <= f.copies <= MAX_COPIES:
            return f"{label}: копій від 1 до {MAX_COPIES}"
        if f.auto and not (quiet and agent and p):
            return f"{label}: друк без вікна недоступний"
    return None


async def print_settings(db: AsyncSession, branch_id: str) -> PrintSettings:
    saved = await _saved(db, f"print:{branch_id}")
    forms = {k: {"printerId": None, "copies": 1, "auto": False} for k in FORMS}
    return PrintSettings(**(saved or {"printers": [], "forms": forms}), branch_id=branch_id, agent=False)


async def save_print(db: AsyncSession, branch_id: str, b: PrintInput) -> PrintSettings:
    if wrong := print_error(b, agent=False):
        raise bad(wrong)
    await _save(db, f"print:{branch_id}", PrintInput(printers=b.printers, forms=b.forms).model_dump(by_alias=True))
    return await print_settings(db, branch_id)


# ---------------------------------------------------------------- messages

def messages_error(s: MessageSettings) -> str | None:
    if [t.event for t in s.templates] != list(EVENTS):
        return "Налаштування повідомлень неповні: оновіть сторінку"
    for t in s.templates:
        label, modes = EVENTS[t.event]
        if t.mode not in modes:
            return f"{label}: такого надсилання немає"
        if not t.text.strip():
            return f"{label}: Текст порожній"
        known = VARS | ONLY.get(t.event, set())
        strange = next((v for v in re.findall(r"\{([^{}]*)\}", t.text) if v not in known), None)
        if strange is not None:
            return f"{label}: Невідома змінна {{{strange}}}"
        if re.search(r"[{}]", re.sub(r"\{[^{}]*\}", "", t.text)):
            return f"{label}: Зайва дужка {{ або }}"
    return None if s.from_ < s.till else "Кінець має бути пізніше за початок"


async def message_settings(db: AsyncSession) -> MessageSettings:
    saved = await _saved(db, "messages") or DEFAULT["messages"]
    # SMS chosen while nothing was sent yet: it costs money, so the admin has to choose it once more
    old = {} if saved.get("sends") else {"first": "last" if saved["first"] == "sms" else saved["first"], "spare": "email"}
    return MessageSettings(**{**saved, **old})


async def save_messages(db: AsyncSession, b: MessageSettings) -> MessageSettings:
    if wrong := messages_error(b):
        raise bad(wrong)
    await _save(db, "messages", {**b.model_dump(by_alias=True), "sends": True})
    return b


# ---------------------------------------------------------------- discounts

async def discount_settings(db: AsyncSession) -> DiscountSettings:
    return DiscountSettings(**(await _saved(db, "discounts") or DEFAULT["discounts"]))


async def save_discounts(db: AsyncSession, b: DiscountSettings) -> DiscountSettings:
    await _save(db, "discounts", b.model_dump(by_alias=True))
    return b
