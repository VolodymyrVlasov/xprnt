"""Rules of «Замовлення»: from the form to «Готово». The contract and the wording are of admin-v2 mocks/handlers/orderDoc.ts."""
import uuid
from decimal import Decimal
from typing import Any, Optional

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.order import OrderComments, OrderEvents, OrderItems, Orders
from src.models.prepress import ItemChecks
from src.models.shipment import Shipments
from src.models.staff import Branches, OwnCompanies
from src.models.user import Users
from src.schemas.order import (
    BulkStatusInput,
    BulkStatusResult,
    Client,
    Comment,
    CommentInput,
    DeliveryInput,
    Event,
    History,
    Item,
    ItemOut,
    ItemsInput,
    OrderDoc,
    OrderInput,
    OrderMoney,
    Posting,
    Receipt,
    Related,
    RelatedDoc,
    ReprintInput,
    RequisitesInput,
    StatusInput,
)
from src.services import baf, bell, clients, designs, imposition, merged, prepress, queue, stock, terms
from src.services.access import aware, full_name, role_of, roles_of, utcnow
from src.services.calculation import calculate_line
from src.services.files import file_url, files_by_id
from src.services.order_base import (
    METHOD,
    OFFICE,
    add_comment,
    cents,
    edo_of,
    find_order,
    forbidden,
    is_mine,
    log,
    log_field,
    makers,
    moment_text,
    next_number,
    order_to_write,
    order_values,
    sees_prices,
    service_log,
    seller_for,
    short_name,
    summary_of,
    visible_ids,
    waits_merged,
)
from src.services.order_money import follow_money, money_of, pay_rest, payments_of, received, start_paid
from src.services.order_states import DEAD, EDITABLE, LABEL, LIFECYCLE, QUOTES, document_refusal, journal_move, stage
from src.services.panel import discount_settings
from src.services.production import executors_of
from src.services.staff import bad, conflict, missing, my_branches, scope_of

CHANNEL = {"site": "Сайт", "telegram": "Telegram", "viber": "Viber", "email": "E-mail", "offline": "Офлайн"}
PARCEL = {
    "created": "Очікує відправлення", "sent": "Відправлено", "transit": "У дорозі", "arrived": "Прибуло",
    "courier": "У курʼєра", "received": "Отримано", "refused": "Відмова",
}
DELIVERY = {"np": "Нова Пошта", "pickup": "Самовивіз", "taxi": "Таксі"}
BUSY = "Замовлення в роботі — вироби змінюються через «Створити на підставі»"


# ---------------------------------------------------------------- the document

def _config(config: Optional[dict], prices: bool) -> Optional[dict]:
    """A worker gets the values of the calculator without its prices."""
    return config if prices or not config else {k: v for k, v in config.items() if k not in ("calc", "discount")}


ITEM_KEYS = (
    "name", "params", "qty", "unit", "price", "discount", "minutes", "layout_ok", "preflight_ok", "impose_ok", "ready",
    "product_id", "materials", "consumption", "work", "files", "config",
)


def item_out(i: OrderItems, prices: bool) -> ItemOut:
    values = {k: getattr(i, k) for k in ITEM_KEYS}
    if not prices:
        values |= {"price": 0, "discount": 0, "config": _config(i.config, False)}
    return ItemOut(**values, id=str(i.id), on_sheets=bool(imposition.parts_of(i.config)))


def comment_out(c: OrderComments) -> Comment:
    keys = ("id", "order_id", "author", "role", "text", "file", "system")
    return Comment(**{k: getattr(c, k) for k in keys}, created_at=aware(c.at))


async def document(db: AsyncSession, user: Users, o: Orders) -> OrderDoc:
    prices = await sees_prices(db, user)
    q = select(OrderComments).where(OrderComments.order_id == o.id).order_by(OrderComments.at)
    block = (await terms.start_blocks(db, [o])).get(o.id)
    unready = (await prepress.unprepared(db, [o])).get(o.id)
    return OrderDoc(
        on_contract=terms.on_contract(await terms.valid_of(db, terms.buyer_of(o))),
        # the sums of a contract are not for those who do not see prices
        start_block={"text": block.text if prices else "Немає оплати", "admin_may": block.admin_may} if block else None,
        print_block={"text": unready, "admin_may": True} if unready else None,
        merged=await merged.info_for(db, o) if prices else None,
        **order_values(o, prices, await edo_of(db, [o])),
        **makers((await executors_of(db, [o])).get(o.id, {})),
        items=[item_out(i, prices) for i in o.items],
        comments=[comment_out(c) for c in (await db.execute(q)).scalars()],
        client=Client(contact_id=o.contact_id, payer_company_id=o.payer_id),
        view_only=not await is_mine(db, user, o),
    )


async def saved(db: AsyncSession, user: Users, o: Orders) -> OrderDoc:
    await db.commit()
    await db.refresh(o)
    return await document(db, user, o)


# ---------------------------------------------------------------- items

def layout_name(number: str, line: int, label: str, original: str) -> str:
    """«O-0943_1_Перед_logo.pdf»: the number, the line, the side, the name given by the customer."""
    return f"{number}_{line}_{label}_{original}"


def name_layouts(number: str, items: list[OrderItems]) -> None:
    """The file itself does not change; two files with one name on one side get different names."""
    for n, it in enumerate(items, 1):
        layouts = it.files.get("layouts")
        if not isinstance(layouts, list):
            continue
        used: set[str] = set()
        named = []
        for f in layouts:
            label, original = str(f.get("label", "")), str(f.get("original", ""))
            name, k = layout_name(number, n, label, original), 2
            while name in used:
                stem, dot, ext = original.rpartition(".")
                name = layout_name(number, n, label, f"{stem} ({k}).{ext}" if dot else f"{original} ({k})")
                k += 1
            used.add(name)
            named.append({**f, "name": name})
        it.files = {**it.files, "layouts": named, "layout": named[0]["name"] if named else None}


async def check_discount(db: AsyncSession, user: Users, lines: list[Any], order: Decimal) -> None:
    """The limits of «Знижки»; the admin has none."""
    if role_of(user) == "admin":
        return
    limits = await discount_settings(db)

    def over(value: Decimal, total: Decimal, pct: float) -> bool:
        return value - cents(total * Decimal(str(pct)) / 100) > Decimal("0.01")

    if any(over(cents(x.discount), cents(x.price), limits.manager_item_pct) for x in lines):
        raise bad(f"Знижка на позицію — до {limits.manager_item_pct:g} %")
    total = sum((cents(x.price) for x in lines), Decimal(0))
    given = sum((cents(x.discount) for x in lines), Decimal(0)) + order
    if over(given, total, limits.manager_order_pct):
        raise bad(f"Знижка на замовлення — до {limits.manager_order_pct:g} %")


async def sell(db: AsyncSession, user: Users, b: Item) -> dict[str, Any]:
    """The values of a new line, or of a line calculated again. The only place where a price comes into an order.

    Quantity, price and materials are what the calculator answers here to the same parameters; those of the form are
    only shown to the person who fills it in. The name and the parameters in words come from the form.
    """
    if not await sees_prices(db, user):
        raise forbidden("Немає доступу до цін")
    try:
        product = uuid.UUID(b.product_id or "")
    except ValueError:
        raise bad(f"«{b.name}» немає в конструкторі: додайте виріб через калькулятор")
    config = b.config or {}
    line = await calculate_line(db, product, config.get("values") or {})
    price, discount = cents(line.price), cents(b.discount)
    if discount > price:
        raise bad("Знижка більша за ціну виробу")
    made = line.model_dump(mode="json", by_alias=True)
    return {
        **b.model_dump(by_alias=False, exclude={"id"}),
        # the prepress makes the imposition, never the form
        "impose_ok": False, "price": price, "discount": discount, "qty": round(line.qty), "unit": line.unit,
        "minutes": round(line.minutes), "config": {**config, "calc": line.calc},
        **{k: made[k] for k in ("materials", "consumption", "work")},
    }


def _same_goods(it: OrderItems, b: Item) -> bool:
    values = lambda c: {k: v for k, v in (c or {}).items() if k == "values"}  # noqa: E731
    return it.product_id == b.product_id and it.qty == b.qty and values(it.config) == values(b.config)


def total_of(items: list[Any], discount: Decimal = Decimal(0)) -> Decimal:
    return max(Decimal(0), sum((cents(i.price) - cents(i.discount) for i in items), Decimal(0)) - discount)


async def change_items(db: AsyncSession, user: Users, ref: str, b: ItemsInput) -> OrderDoc:
    o = await order_to_write(db, user, ref, office=True)
    if o.status not in EDITABLE:
        raise conflict(BUSY)
    prices = await sees_prices(db, user)
    before = {str(i.id): i for i in o.items}
    keys = prepress.keys_of(o.items)
    lines: list[OrderItems] = []
    given: list[OrderItems] = []
    for n, x in enumerate(b.items):
        it = before.pop(x.id or "", None)
        # another price: the person has opened the calculator again
        if it and _same_goods(it, x) and (not prices or x.price == float(it.price)):
            # sold already: the price stays, whatever the calculator says today
            had = it.discount
            checked = await db.get(ItemChecks, it.id)
            for k in ("name", "params", "layout_ok") + (() if checked else ("preflight_ok",)):
                setattr(it, k, getattr(x, k))
            # the imposition is of the server, the form may hold an older one
            it.files = {**x.files, **({"imposition": it.files["imposition"]} if "imposition" in (it.files or {}) else {})}
            if prices:
                if cents(x.discount) > it.price:
                    raise bad("Знижка більша за ціну виробу")
                it.discount = cents(x.discount)
                it.config = {**(x.config or {}), "calc": (it.config or {}).get("calc")}
        else:
            had = it.discount if it else Decimal(0)
            values = await sell(db, user, x)
            it = it or OrderItems(id=uuid.uuid4(), order_id=o.id)
            for k, v in values.items():
                setattr(it, k, v)
        it.position = n
        lines.append(it)
        # a larger discount given by the admin stays; a manager only cannot give one
        if it.discount > had:
            given.append(it)
    await check_discount(db, user, given, Decimal(0))
    o.items = lines
    name_layouts(o.number, lines)
    # the discount of the whole order is kept, as long as there is something to take it from
    o.total, o.summary = total_of(lines, o.discount), summary_of(lines)
    log(db, o, user, "production", "Змінено склад виробів")
    await designs.hold(db, [i.config for i in lines])
    await db.flush()
    await prepress.touch(db, o, keys)
    if await received(db, o.id) > 0:
        await follow_money(db, user, o)
    return await saved(db, user, o)


async def set_ready(db: AsyncSession, user: Users, ref: str, item_id: uuid.UUID, ready: bool) -> OrderDoc:
    """An item is made while the others are still in work."""
    o = await order_to_write(db, user, ref)
    n, it = next(((n, i) for n, i in enumerate(o.items, 1) if i.id == item_id), (0, None))
    if not it:
        raise missing("Виріб не знайдено")
    if not stage("execution") <= stage(o.status) < stage("done"):
        raise conflict("Замовлення не в роботі")
    if it.ready != ready:
        it.ready = ready
        text = f"Виріб {n} готовий" if ready else f"Виріб {n} знову в роботі"
        add_comment(db, o, user, f"✓ {text}" if ready else text, system=True)
        log(db, o, user, "production", text)
    return await saved(db, user, o)


# ---------------------------------------------------------------- requisites

async def _branches(db: AsyncSession) -> dict[uuid.UUID, Branches]:
    return {b.id: b for b in (await db.execute(select(Branches).order_by(Branches.created_at))).scalars()}


def delivery_at(d: DeliveryInput, branch: Branches) -> dict:
    """An order is collected where it is handed over."""
    out = {"type": d.type, "ttn": None, "city": d.city, "point": d.point}
    return {**out, "city": None, "point": branch.name} if d.type == "pickup" else out


def delivery_text(d: dict) -> str:
    return ", ".join(x for x in (DELIVERY[d["type"]], d.get("city"), d.get("point")) if x)


async def _set_client(db: AsyncSession, o: Orders, contact_id: uuid.UUID, payer_id: Optional[uuid.UUID]) -> None:
    contact = await clients.get_client(db, "contacts", contact_id)
    payer = await clients.get_client(db, "companies", payer_id) if payer_id else None
    o.contact_id, o.contact_name = contact.id, contact.name
    o.payer_id, o.payer_name = (payer.id, payer.name) if payer else (None, None)
    # an employee or a supplier who orders is a client too
    contact.is_client = True
    if payer:
        payer.is_client = True


async def change_requisites(db: AsyncSession, user: Users, ref: str, b: RequisitesInput) -> OrderDoc:
    o = await order_to_write(db, user, ref, office=True)
    sent = b.model_fields_set
    branches = await _branches(db)
    if sent == {"production_branch_id"}:
        _move_production(db, user, o, branches, b.production_branch_id)
        return await saved(db, user, o)
    # only the deadline may move after the work has started
    if o.status not in EDITABLE and not (sent == {"finish_at"} and o.status not in ("successful", *DEAD)):
        raise conflict("Замовлення в роботі — реквізити не змінюються")
    money = await payments_of(db, o.id)

    if b.organization_id or b.payment_method:
        method = b.payment_method or o.payment_method or "bank"
        seller = await seller_for(db, b.organization_id or o.company_id, method)
        if b.organization_id and seller.id != o.company_id:
            if any(not p.canceled for p in money):
                raise conflict("За замовленням уже є оплата: організацію не змінюють")
            if o.super_order and (await merged.find(db, o.super_order)).invoice:
                raise conflict(f"{o.super_order} уже має рахунок: організацію не змінюють")
            was = await db.get(OwnCompanies, o.company_id)
            log_field(db, o, user, "Організація", short_name(was), short_name(seller))
            o.company_id = seller.id
        if b.payment_method:
            log_field(db, o, user, "Оплата", METHOD.get(o.payment_method, "—"), METHOD[b.payment_method])
            o.payment_method = b.payment_method
    if b.branch_id and b.branch_id != o.branch_id:
        branch = branches.get(b.branch_id)
        if not branch or not branch.pickup:
            raise bad("Філія не видає замовлень")
        log_field(db, o, user, "Приймає й видає", branches[o.branch_id].name, branch.name)
        o.branch_id = branch.id
        if o.delivery["type"] == "pickup":
            o.delivery = {**o.delivery, "point": branch.name}
    if b.production_branch_id:
        _move_production(db, user, o, branches, b.production_branch_id)
    if b.finish_at:
        log_field(db, o, user, "Дедлайн", moment_text(o.finish_at, o.deadline_has_time), moment_text(b.finish_at))
        o.finish_at, o.deadline_has_time = b.finish_at, True
    if b.channel:
        log_field(db, o, user, "Канал звернення", CHANNEL[o.channel], CHANNEL[b.channel])
        o.channel = b.channel
    if b.is_urgent is not None and b.is_urgent != o.urgent:
        if o.status != "calculation":
            raise conflict("«Терміново» змінюється лише в стані «Розрахунок»")
        o.urgent = b.is_urgent
    if b.delivery:
        # the number belongs to the ТТН: requisites neither set nor lose it
        if o.delivery.get("ttn"):
            raise conflict(f"Спершу видаліть ТТН {o.delivery['ttn']}")
        new = delivery_at(b.delivery, branches[o.branch_id])
        log_field(db, o, user, "Доставка", delivery_text(o.delivery), delivery_text(new))
        o.delivery = new
    if b.contact_id:
        was = f"{o.contact_name} · {o.payer_name or 'особисто'}"
        moves = (b.payer_company_id or b.contact_id) != terms.buyer_of(o)
        if moves and o.super_order:
            await merged.leave(db, user, o)
        await _set_client(db, o, b.contact_id, b.payer_company_id)
        log_field(db, o, user, "Контакт · Платник", was, f"{o.contact_name} · {o.payer_name or 'особисто'}")
        if moves:
            await merged.collect(db, o)
    return await saved(db, user, o)


def _move_production(db: AsyncSession, user: Users, o: Orders, branches: dict, to: Optional[uuid.UUID]) -> None:
    """«Виготовляє» may change until the order is being printed."""
    if to == o.production_branch_id:
        return
    if not 0 <= stage(o.status) < stage("printing"):
        raise conflict("Замовлення вже друкується")
    branch = branches.get(to)
    if not branch or not branch.workshop:
        raise conflict("Філія не має цеху")
    log_field(db, o, user, "Виготовляє", branches[o.production_branch_id].name, branch.name, "production")
    o.production_branch_id = branch.id


# ---------------------------------------------------------------- new orders

async def _number(db: AsyncSession, o: Orders) -> None:
    o.number_id = await next_number(db, o.source)
    o.number = f"{o.source}-{o.number_id:04d}"


async def create(db: AsyncSession, user: Users, request: Request, b: OrderInput) -> Orders:
    if role_of(user) not in OFFICE:
        raise forbidden("Недостатньо прав")
    if not b.items:
        raise bad("Додайте хоча б один виріб")
    discount = cents(b.discount)
    seller = await seller_for(db, b.organization_id, b.payment_method)
    branches = await _branches(db)
    scope = await scope_of(db, user, request)
    home = (await my_branches(db, user))[1]
    branch = branches.get(b.branch_id or uuid.UUID(scope[0] if len(scope) == 1 else home))
    if not branch or branch.id not in await visible_ids(db, user):
        raise bad("Виберіть філію")
    workshop = branch if branch.workshop else next(x for x in branches.values() if x.workshop)
    made = branches.get(b.production_branch_id) if b.production_branch_id else workshop
    if not made or not made.workshop:
        raise bad("Філія не має цеху")
    old = await baf.convertible(db, b.baf_order_id) if b.baf_order_id else None
    items = [OrderItems(id=uuid.uuid4(), position=n, **await sell(db, user, x)) for n, x in enumerate(b.items)]
    # the price agreed in BAF is not a discount of the manager
    agreed = old is not None and total_of(items, discount) >= old.total
    await check_discount(db, user, items, Decimal(0) if agreed else discount)
    total = total_of(items, discount)
    o = Orders(
        id=uuid.uuid4(), source="O", company_id=seller.id, branch_id=branch.id, production_branch_id=made.id,
        manager_id=user.id, manager_name=full_name(user), status="calculation" if b.as_quote else "pending",
        payment_status="pending", payment_method=b.payment_method, total=total, discount=discount, channel=b.channel,
        urgent=b.urgent, delivery=delivery_at(b.delivery, branch), summary=summary_of(items), finish_at=b.deadline,
        deadline_has_time=b.deadline_has_time, items=items,
    )
    await _set_client(db, o, b.contact_id, b.payer_company_id)
    if old:
        baf.take(o, old, discount)
    await _number(db, o)
    name_layouts(o.number, items)
    db.add(o)
    await db.flush()
    await designs.hold(db, [i.config for i in items])
    await prepress.touch(db, o)
    log(db, o, user, "origin", f"Створено {'розрахунок' if b.as_quote else 'замовлення'} · {CHANNEL[b.channel]}")
    if old:
        await baf.converted(db, user, o, old)
    await merged.collect(db, o)
    await queue.documents(db, user, o)
    await db.commit()
    return o


async def accept(db: AsyncSession, user: Users, ref: str) -> Orders:
    """An order of the site gets its manager."""
    o = await order_to_write(db, user, ref, office=True)
    if o.manager_id:
        raise conflict(f"Замовлення вже прийняв інший менеджер: {o.manager_name}")
    o.manager_id, o.manager_name = user.id, full_name(user)
    log(db, o, user, "status", "Замовлення прийнято")
    await start_paid(db, user, o)
    await db.commit()
    return o


COPIED = tuple(k for k in ITEM_KEYS if k not in ("impose_ok", "ready"))


def _copy_of(user: Users, o: Orders, items: list[OrderItems], **values: Any) -> Orders:
    keys = (
        "source", "contact_id", "contact_name", "payer_id", "payer_name", "company_id", "branch_id",
        "production_branch_id", "payment_method", "channel", "urgent", "deadline_has_time",
    )
    return Orders(
        **{k: getattr(o, k) for k in keys},
        id=uuid.uuid4(),
        origin_id=o.id,
        manager_id=o.manager_id or user.id,
        manager_name=o.manager_name or full_name(user),
        delivery={k: v for k, v in o.delivery.items() if k != "manual"} | {"ttn": None},
        summary=summary_of(items),
        items=items,
        **values,
    )


def _copied(items: list[OrderItems]) -> list[OrderItems]:
    return [OrderItems(id=uuid.uuid4(), position=n, **{k: getattr(i, k) for k in COPIED}) for n, i in enumerate(items)]


async def repeat(db: AsyncSession, user: Users, ref: str, with_changes: bool) -> Orders:
    """A new order with the same items. The old deadline has passed, so there is none."""
    o = await order_to_write(db, user, ref, office=True)
    lines = _copied(o.items)
    r = _copy_of(
        user, o, lines, status="calculation" if with_changes else "pending", payment_status="pending",
        total=total_of(lines, o.discount), discount=o.discount,
    )
    await _number(db, r)
    name_layouts(r.number, lines)
    db.add(r)
    await db.flush()
    await prepress.touch(db, r)
    how = "зі змінами" if with_changes else "без змін"
    log(db, o, user, "documents", f"Створено повтор {r.number} · {how}")
    log(db, r, user, "origin", f"Повтор замовлення {o.number} · {how}")
    await merged.collect(db, r)
    await queue.documents(db, user, r)
    await db.commit()
    return r


async def reprint(db: AsyncSession, user: Users, ref: str, b: ReprintInput) -> Orders:
    """«Передрук (брак)»: the same goods, nothing to pay, ready for work at once."""
    o = await order_to_write(db, user, ref, office=True)
    if stage(o.status) < stage("printed"):
        raise conflict("Передрук — лише для замовлень від «Надруковано»")
    if not b.items or not b.reason or not b.responsible:
        raise bad("Виберіть позиції, причину й відповідального")
    lines = []
    for n, x in enumerate(b.items):
        it = next((i for i in o.items if i.id == x.id), None)
        if not it:
            raise bad("Виріб не знайдено")
        if x.qty > it.qty:
            raise bad(f"«{it.name}»: у замовленні {it.qty} {it.unit}")
        line = _copied([it])[0]
        line.position, line.qty = n, x.qty
        line.price, line.discount = cents(it.price * x.qty / it.qty), Decimal(0)
        line.consumption = [{**c, "qty": round(c["qty"] * x.qty / it.qty, 4)} for c in it.consumption]
        lines.append(line)
    why = {"number": o.number, "reason": b.reason, "responsible": b.responsible, "loss": 0}
    r = _copy_of(
        user, o, lines, status="paid", payment_status="paid", total=Decimal(0), discount=Decimal(0), reprint=why,
        finish_at=None,
    )
    await _number(db, r)
    name_layouts(r.number, lines)
    db.add(r)
    await db.flush()
    await prepress.touch(db, r)
    log(db, o, user, "documents", f"Створено передрук {r.number} · {b.reason}")
    log(db, r, user, "origin", f"Передрук (брак) замовлення {o.number} · {b.reason}")
    if b.comment:
        add_comment(db, r, user, b.comment)
    await db.commit()
    return r


# ---------------------------------------------------------------- states

def _dates(o: Orders, before: str) -> None:
    """The waybill has the day it was ready."""
    done = stage("done")
    if stage(before) < done <= stage(o.status):
        o.ready_at = utcnow()
    elif stage(o.status) < done and o.status not in DEAD:
        o.ready_at = None
    if o.status == "successful":
        o.done_at = utcnow()
    elif o.status not in DEAD:
        o.done_at = None


async def _go(db: AsyncSession, user: Users, o: Orders, to: str) -> None:
    before = o.status
    o.status, o.auto_started = to, False
    if to != "paid":
        # start_paid tells about the next state at once
        await bell.moved(db, user, o, before)
    if to == "canceled":
        o.canceled_from = before
    if to == "paid":
        await pay_rest(db, user, o)
    if before in QUOTES and stage(to) > 0:
        # a confirmed quote of a payer with a contract joins the super-order
        await merged.collect(db, o)
    _dates(o, before)
    await stock.follow_order(db, o, before)
    await queue.message(db, user, o, queue.event_of(o))
    await queue.documents(db, user, o, before)


def carried(db: AsyncSession, o: Orders, to: str, service: str, text: str) -> None:
    """A delivery service has taken the parcel or handed it over."""
    before = o.status
    o.status, o.auto_started = to, False
    _dates(o, before)
    service_log(db, o, service, "status", text, **{"from": before, "to": to})


async def change_status(db: AsyncSession, user: Users, ref: str, b: StatusInput) -> OrderDoc:
    o = await order_to_write(db, user, ref)
    before, roles = o.status, roles_of(user)
    if b.status == "canceled":
        if role_of(user) not in OFFICE:
            raise forbidden("Недостатньо прав")
        if stage(before) < 0:
            raise conflict("Перехід недоступний")
        if not b.reason:
            raise bad("Вкажіть причину скасування")
        await stock.write_off_canceled(db, o, b.write_off)
        await _go(db, user, o, "canceled")
        add_comment(db, o, user, f"✕ Замовлення скасовано: {b.reason}{f'. {b.comment}' if b.comment else ''}", system=True)
        log(db, o, user, "status", f"Замовлення скасовано · {b.reason}", **{"from": before, "to": "canceled"})
        return await saved(db, user, o)

    block = (await terms.start_blocks(db, [o])).get(o.id)
    unready = (await prepress.unprepared(db, [o])).get(o.id)
    if refusal := document_refusal(roles, before, b.status, block, waits_merged(o), unready):
        raise conflict(refusal)
    back = stage(b.status) < stage(before)
    if back and (not b.reason or len(b.comment) < 5):
        raise bad("Вкажіть причину й коментар (від 5 символів)")
    await _go(db, user, o, b.status)
    move = {"from": before, "to": b.status}
    if back:
        add_comment(db, o, user, f"↩ Повернуто на «{LABEL[b.status]}»: {b.reason}. {b.comment}", system=True)
        log(db, o, user, "status", f"Повернуто · {b.reason}", **move)
    else:
        log(db, o, user, "status", "Стан змінено", **move, skipped=LIFECYCLE[stage(before) + 1 : stage(b.status)])
        await start_paid(db, user, o)
    return await saved(db, user, o)


async def bulk_status(db: AsyncSession, user: Users, b: BulkStatusInput) -> BulkStatusResult:
    """Each order by itself: what cannot move stays and is named."""
    mine, roles = await visible_ids(db, user), roles_of(user)
    q = select(Orders).where(Orders.id.in_(b.ids)).order_by(Orders.number).with_for_update()
    changed, skipped = [], []
    for o in (await db.execute(q)).scalars().all():
        # asked again for every order: the ones before have changed the debt
        block = (await terms.start_blocks(db, [o])).get(o.id)
        unready = (await prepress.unprepared(db, [o])).get(o.id)
        if not {o.branch_id, o.production_branch_id} & mine or not journal_move(roles, o.status, b.status, block, waits_merged(o), unready):
            skipped.append(o.number)
            continue
        before = o.status
        await _go(db, user, o, b.status)
        log(db, o, user, "status", "Стан змінено", **{"from": before, "to": b.status})
        await start_paid(db, user, o)
        changed.append(o.number)
    await db.commit()
    return BulkStatusResult(changed=changed, skipped=skipped)


# ---------------------------------------------------------------- comments, history, related

async def comment(db: AsyncSession, user: Users, ref: str, b: CommentInput) -> Comment:
    o = await order_to_write(db, user, ref)
    if not b.text and not b.file:
        raise bad("Коментар порожній")
    file = None
    if b.file:
        stored = (await files_by_id(db, [b.file.id])).get(b.file.id) if b.file.id else None
        if b.file.id and not stored:
            raise bad("Файл не знайдено")
        file = {"name": b.file.name, "size": b.file.size}
        if stored:
            file |= {"id": str(stored.id), "url": file_url(stored.id)}
    c = add_comment(db, o, user, b.text, file)
    await bell.mentioned(db, user, b.text, order=o.number)
    log(db, o, user, "comments", f"Додано файл «{b.file.name}» до коментарів" if b.file else "Додано коментар")
    await db.commit()
    return comment_out(c)


async def comment_many(db: AsyncSession, user: Users, ids: list[uuid.UUID], text: str) -> int:
    if not text:
        raise bad("Коментар порожній")
    for i in dict.fromkeys(ids):
        o = await order_to_write(db, user, str(i))
        add_comment(db, o, user, text)
        await bell.mentioned(db, user, text, order=o.number)
        log(db, o, user, "comments", "Додано коментар")
    await db.commit()
    return len(set(ids))


async def history(db: AsyncSession, user: Users, ref: str, types: list[str]) -> History:
    o = await find_order(db, ref)
    q = select(OrderEvents).where(OrderEvents.order_id == o.id).order_by(OrderEvents.at, OrderEvents.id)
    rows = list((await db.execute(q)).scalars())
    shipped = next((e.at for e in reversed(rows) if e.data.get("to") == "shipped"), None)
    finish: dict[str, Any] = {"type": "running", "at": None, "status": o.status}
    if o.status == "successful":
        finish |= {"type": "issue" if o.delivery["type"] == "pickup" else "ship", "at": o.done_at and aware(o.done_at)}
    elif o.status == "shipped":
        finish |= {"type": "ship", "at": shipped and aware(shipped)}
    created = aware(o.created_at)
    origin = {
        "type": "client" if o.source == "W" else "manager", "channel": CHANNEL[o.channel],
        "author": rows[0].author if rows else o.manager_name or "", "at": created,
    }
    prices = await sees_prices(db, user)
    shown = [
        e for e in rows
        # the sums are in the texts about the money
        if (prices or e.group != "payment") and (not types or e.group == "origin" or e.group in types)
    ]
    return History(
        number=o.number,
        origin=origin,
        finish=finish,
        duration_min=max(0, round(((finish["at"] or utcnow()) - created).total_seconds() / 60)),
        events=[
            Event(
                id=str(e.id), at=aware(e.at), author=e.author, role=e.role, group=e.group, text=e.text,
                from_=e.data.get("from"), **{k: e.data.get(k) for k in ("to", "old", "new", "skipped", "link")},
                system=True if e.author in (prepress.PREFLIGHT, prepress.IMPOSITION) else None,
            )
            for e in shown
        ],
    )


def _by(p: Posting) -> Optional[str]:
    return f"Вручну · {p.author}" if p.manual else None


def _money_nodes(m: OrderMoney) -> list[RelatedDoc]:
    """Payments with what was returned, receipts with their returns."""
    def receipt(r: Receipt) -> RelatedDoc:
        back, failed = r.kind == "return", r.state == "error"
        return RelatedDoc(
            id=str(r.id), type="fiscal_return" if back else "fiscal", number=f"ФН {r.number}" if r.number else "без номера",
            datetime=r.at, amount=-r.amount if back else r.amount, state="Не фіскалізовано" if failed else "Фіскалізовано",
            canceled=True if failed else None, source=f"ПРРО · {m.company_name}", url=f"/cash/{r.id}",
            note=r.error.text if r.error else _by(r.posting), children=[receipt(x) for x in m.receipts if x.source_id == r.id],
        )

    out = []
    for p in m.payments:
        url, way, off = f"/orders/{m.number}", METHOD[p.method], p.canceled
        out.append(
            RelatedDoc(
                id=str(p.id), type="payment", number=p.number, datetime=p.at, amount=p.amount, canceled=True if off else None,
                state="Скасовано" if off else "Проведено", source=way, url=url, note=f"{off.reason} · {off.author}" if off else _by(p.posting),
                children=[
                    RelatedDoc(
                        id=str(r.id), type="refund", number=r.number, datetime=r.posting.at, amount=-r.amount, state="Проведено",
                        source=way, url=url, note=r.posting.reason,
                    )
                    for r in p.refunds
                ],
            )
        )
    return out + [receipt(r) for r in m.receipts if not r.source_id]


async def _merged_nodes(db: AsyncSession, o: Orders) -> list[RelatedDoc]:
    """The super-order; the share of this order is the sum. Its payments are among those of the order."""
    if not (info := await merged.info_for(db, o)):
        return []
    s = await merged.find(db, info["number"])
    share = info["paidAmount"] if info["paidAmount"] and not info["ownPayment"] else None
    return [RelatedDoc(
        id=s.number, type="merged", number=s.number, datetime=aware(s.created_at), amount=share, state=merged.STATE_LABEL[info["state"]],
        source=s.manager_name, url=f"/super-orders/{s.number}", note=f"Рахунок {s.invoice_number}" if s.invoice else None,
    )]


async def related(db: AsyncSession, user: Users, ref: str) -> Related:
    """Payments and the orders made from this one."""
    o = await find_order(db, ref)
    prices = await sees_prices(db, user)
    money = await money_of(db, o) if prices else None
    tree = [*await _merged_nodes(db, o), *_money_nodes(money)] if money else []
    s = (await db.execute(select(Shipments).where(Shipments.order_id == o.id))).scalar_one_or_none()
    if s:
        tree.append(
            RelatedDoc(
                id=str(s.id), type="ttn", number=s.ttn, datetime=aware(s.created_at), amount=None, state=PARCEL[s.state],
                source="Нова Пошта", url=f"/orders/{o.number}",
            )
        )
    made = select(Orders).where(Orders.origin_id == o.id).order_by(Orders.created_at)
    for d in (await db.execute(made)).scalars():
        note = f"Передрук (брак) · {d.reprint['reason']}" if d.reprint else "Повтор"
        tree.append(
            RelatedDoc(
                id=str(d.id), type="reprint" if d.reprint else "repeat", number=d.number, datetime=aware(d.created_at),
                amount=d.total if prices else None, state=LABEL[d.status], source=d.manager_name or "—",
                url=f"/orders/{d.number}", note=note,
            )
        )
    got, back = (money.received, money.refunded) if money else (0, 0)
    fiscalized = money.fiscalized if money else 0
    carried = round(money.baf.paid - money.baf.refunded, 2) if money and money.baf else 0
    if o.baf and prices:
        tree = [*await baf.related(db, o), *tree]
    summary = {"received": got, "refunded": back, "balance": round(got - back, 2), "fiscalized": fiscalized, "carried": carried}
    return Related(number=o.number, summary=summary, tree=tree)
