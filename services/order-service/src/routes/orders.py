"""«Замовлення»: the journal, the document, the money of an order."""
import uuid
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db
from src.models.order import OrderPayments
from src.models.user import Users
from src.schemas.order import (
    BulkStatusInput,
    BulkStatusResult,
    CancelInput,
    Comment,
    CommentInput,
    CommentsInput,
    DocRow,
    Facets,
    History,
    ItemsInput,
    OrderDoc,
    OrderInput,
    OrderMoney,
    OrderOut,
    OrderPage,
    OrderTab,
    OutboxInput,
    Participant,
    Payment,
    PaymentInput,
    PaymentResult,
    ReadyInput,
    Related,
    RepeatInput,
    ReprintInput,
    RequisitesInput,
    SendInput,
    StatusInput,
    TableSettings,
    Transition,
)
from src.schemas.money import LinkInput, ReceiptRow, ReturnInput, SaleInput
from src.services import acquiring, cash, modules, order_docs, order_journal, order_messages, order_money, orders, outbox, receipts, returns
from src.services.files import file_url, save_file
from src.services.order_base import OFFICE, find_order, forbidden, order_to_write, orders_out, sees_prices
from src.services.access import role_of
from src.services.rights import require_right
from src.services.staff import missing

router = APIRouter(tags=["orders"])
allowed = require_right("orders")
# the biggest file of a layout, as the calculator says
LAYOUT_MB = 200


async def office(user: Users = Depends(allowed)) -> Users:
    if role_of(user) not in OFFICE:
        raise forbidden("Недостатньо прав")
    return user


async def money_reader(user: Users = Depends(office), db: AsyncSession = Depends(get_db)) -> Users:
    if not await sees_prices(db, user):
        raise forbidden("Немає доступу до цін")
    return user


# ---------------------------------------------------------------- journal

@router.get("/orders", response_model=OrderPage)
@router.get("/orders/", response_model=OrderPage, include_in_schema=False)
async def list_orders(
    request: Request,
    cursor: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    user: Users = Depends(allowed),
):
    return await order_journal.journal(db, user, request, cursor, limit)


@router.get("/orders/count")
async def count_orders(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return {"count": await order_journal.tab_count(db, user, request)}


@router.get("/orders/facets", response_model=Facets)
async def order_facets(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await order_journal.facets(db, user, request)


@router.get("/orders/transitions", response_model=list[Transition])
async def order_transitions(ids: str = "", db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await order_journal.transitions(db, user, ids.split(","))


@router.get("/orders/participants/search", response_model=list[Participant])
async def search_participants(
    q: str = Query("", max_length=200), scope: str = "all", db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)
):
    return await order_journal.participants(db, user, q, scope)


@router.get("/orders/ready-for-pickup")
async def ready_for_pickup(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    return await order_journal.ready_for_pickup(db, user, request)


@router.get("/dashboard/attention")
async def attention(request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await order_journal.attention(db, user, request)


@router.post("/orders/bulk-status", response_model=BulkStatusResult)
async def bulk_status(body: BulkStatusInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await orders.bulk_status(db, user, body)


@router.post("/orders/comments")
async def comment_orders(body: CommentsInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return {"added": await orders.comment_many(db, user, body.order_ids, body.text)}


@router.post("/orders/files", status_code=status.HTTP_201_CREATED)
async def upload_file(file: UploadFile = File(), db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)) -> dict[str, Any]:
    """A layout or a file of a comment: uploaded first, then named in the item or in the comment by its id."""
    row = await save_file(db, file, user.id, LAYOUT_MB)
    return {"id": row.id, "name": row.name, "size": row.size, "url": file_url(row.id)}


@router.post("/orders", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
async def create_order(body: OrderInput, request: Request, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return (await orders_out(db, user, [await orders.create(db, user, request, body)]))[0]


# ---------------------------------------------------------------- the journal of a person

@router.get("/users/me/order-tabs", response_model=list[OrderTab])
async def get_tabs(db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await order_journal.tabs_of(db, user)


@router.put("/users/me/order-tabs", response_model=list[OrderTab])
async def put_tabs(body: list[OrderTab], db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await order_journal.save_tabs(db, user, body)


@router.get("/users/me/table-settings/orders", response_model=TableSettings)
async def get_table(db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await order_journal.table(db, user)


@router.put("/users/me/table-settings/orders", response_model=TableSettings)
async def put_table(body: TableSettings, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await order_journal.save_table(db, user, body)


@router.delete("/users/me/table-settings/orders", response_model=TableSettings)
async def reset_table(db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await order_journal.save_table(db, user, None)


# ---------------------------------------------------------------- document

@router.get("/orders/{ref}", response_model=OrderDoc)
async def get_order(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await orders.document(db, user, await find_order(db, ref))


@router.put("/orders/{ref}", response_model=OrderDoc)
async def put_order(ref: str, body: RequisitesInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await orders.change_requisites(db, user, ref, body)


@router.put("/orders/{ref}/status", response_model=OrderDoc)
async def put_status(ref: str, body: StatusInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await orders.change_status(db, user, ref, body)


@router.put("/orders/{ref}/items", response_model=OrderDoc)
async def put_items(ref: str, body: ItemsInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await orders.change_items(db, user, ref, body)


@router.patch("/orders/{ref}/items/{item_id}", response_model=OrderDoc)
async def patch_item(
    ref: str, item_id: uuid.UUID, body: ReadyInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)
):
    return await orders.set_ready(db, user, ref, item_id, body.ready)


@router.post("/orders/{ref}/accept", response_model=OrderOut)
async def accept_order(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return (await orders_out(db, user, [await orders.accept(db, user, ref)]))[0]


@router.post("/orders/{ref}/comments", response_model=Comment, status_code=status.HTTP_201_CREATED)
async def add_comment(ref: str, body: CommentInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await orders.comment(db, user, ref, body)


@router.post("/orders/{ref}/repeat", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
async def repeat_order(ref: str, body: RepeatInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return (await orders_out(db, user, [await orders.repeat(db, user, ref, body.with_changes)]))[0]


@router.post("/orders/{ref}/reprint", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
async def reprint_order(ref: str, body: ReprintInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return (await orders_out(db, user, [await orders.reprint(db, user, ref, body)]))[0]


@router.get("/orders/{ref}/history", response_model=History, response_model_exclude_none=True)
async def order_history(ref: str, types: str = "", db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await orders.history(db, user, ref, [t for t in types.split(",") if t])


@router.get("/orders/{ref}/related", response_model=Related)
async def order_related(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await orders.related(db, user, ref)


# ---------------------------------------------------------------- text for the client

@router.get("/orders/{ref}/message")
async def order_message(ref: str, event: str, db: AsyncSession = Depends(get_db), user: Users = Depends(money_reader)):
    return await order_messages.text_for(db, await find_order(db, ref), event)


@router.get("/orders/{ref}/confirmation")
async def order_confirmation(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(money_reader)):
    return await order_messages.confirmation(db, user, ref)


@router.post("/orders/{ref}/confirmation/copied", status_code=status.HTTP_204_NO_CONTENT)
async def confirmation_copied(ref: str, db: AsyncSession = Depends(get_db), user: Users = Depends(money_reader)):
    await order_messages.copied(db, user, ref)


@router.post("/orders/{ref}/confirmation", status_code=status.HTTP_201_CREATED)
async def send_confirmation(ref: str, body: SendInput, db: AsyncSession = Depends(get_db), user: Users = Depends(money_reader)):
    await order_messages.confirm(db, user, ref, body)
    return {"sent": True}


@router.post("/orders/{ref}/notify")
async def notify_client(ref: str, body: SendInput, db: AsyncSession = Depends(get_db), user: Users = Depends(office)):
    await order_messages.notify(db, user, ref, body)
    return {"ok": True}


@router.get("/outbox")
async def get_outbox(db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    return await outbox.listed(db, user)


@router.post("/outbox")
async def act_outbox(body: OutboxInput, db: AsyncSession = Depends(get_db), user: Users = Depends(allowed)):
    late = await outbox.act(db, user, body.ids, body.action)
    return {"late": late, "items": await outbox.listed(db, user)}


# ---------------------------------------------------------------- money

@router.get("/orders/{ref}/money", response_model=OrderMoney)
async def order_money_of(ref: str, db: AsyncSession = Depends(get_db), _: Users = Depends(money_reader)):
    return await order_money.money_of(db, await find_order(db, ref))


@router.get("/orders/{ref}/returnable")
async def order_returnable(ref: str, db: AsyncSession = Depends(get_db), _: Users = Depends(money_reader)) -> dict[str, Any]:
    r = await returns.returnable(db, await find_order(db, ref))
    lines = [{**x, "value": float(x["value"]), "rest": float(x["rest"])} for x in r["lines"]]
    return {**r, "left": float(r["left"]), "lines": lines, "sources": [{**x, "left": float(x["left"])} for x in r["sources"]]}


@router.post("/orders/{ref}/return", response_model=list[ReceiptRow], status_code=status.HTTP_201_CREATED)
async def return_order(ref: str, body: ReturnInput, db: AsyncSession = Depends(get_db), user: Users = Depends(money_reader)):
    o = await order_to_write(db, user, ref, office=True)
    return await cash.rows(db, await returns.return_order(db, user, o, body))


@router.post("/orders/{ref}/payments", response_model=PaymentResult, status_code=status.HTTP_201_CREATED)
async def post_payment(ref: str, body: PaymentInput, db: AsyncSession = Depends(get_db), user: Users = Depends(money_reader)):
    o = await order_to_write(db, user, ref, office=True)
    if body.method in acquiring.SERVICES:
        # the service may know about the payment already: then it is posted as its own, and the manual one is not needed
        await db.commit()
        try:
            found = await acquiring.check_order(db, o.id, body.method)
        except HTTPException:
            await db.rollback()
            found = None
        if found:
            money = await order_money.money_of(db, await find_order(db, ref))
            return PaymentResult(money=money, found=True, receipt=money.receipts[-1] if money.receipts else None)
        o = await order_to_write(db, user, ref, office=True)
    await order_money.add_payment(db, user, o, body)
    receipt = None
    if body.receipt and order_money.needs_receipt(body.method) and await modules.is_on(db, "kasa"):
        o = await order_to_write(db, user, ref)
        sale = SaleInput(key=body.key, order_id=ref, method=body.method, amount=body.amount, reason=body.reason, send=body.send)
        try:
            receipt = await receipts.issue_sale(db, user, o, sale)
        except HTTPException:
            # the payment stays: it is seen in «Фіскалізувати чек»
            await db.rollback()
        o = await find_order(db, ref)
    money = await order_money.money_of(db, o)
    return PaymentResult(money=money, receipt=next((r for r in money.receipts if receipt and r.id == receipt.id), None))


@router.post("/orders/{ref}/payments/check")
async def check_payment(ref: str, db: AsyncSession = Depends(get_db), _: Users = Depends(money_reader)):
    """«Перевірити»: asks the service about the links of the order."""
    o = await find_order(db, ref)
    p = await acquiring.check_order(db, o.id)
    return {"payment": p and order_money.payment_out(p), "money": await order_money.money_of(db, await find_order(db, ref))}


@router.post("/orders/{ref}/pay-link")
async def pay_link(ref: str, body: LinkInput, db: AsyncSession = Depends(get_db), user: Users = Depends(money_reader)):
    o = await order_to_write(db, user, ref, office=True)
    return await acquiring.pay_link(db, user, o, body.method)


@router.post("/payments/{payment_id}/cancel", response_model=Payment)
async def cancel_payment(
    payment_id: uuid.UUID, body: CancelInput, db: AsyncSession = Depends(get_db), user: Users = Depends(money_reader)
):
    order_id = (await db.execute(select(OrderPayments.order_id).where(OrderPayments.id == payment_id))).scalar_one_or_none()
    if not order_id:
        raise missing("Оплату не знайдено")
    o = await order_to_write(db, user, str(order_id), office=True)
    p = await db.get(OrderPayments, payment_id, populate_existing=True)
    await order_money.cancel_payment(db, user, o, p, body.reason)
    await db.commit()
    return order_money.payment_out(p)


@router.get("/orders/{ref}/documents", response_model=list[DocRow])
async def order_documents(ref: str, db: AsyncSession = Depends(get_db), _: Users = Depends(money_reader)):
    return await order_docs.rows_of(db, await find_order(db, ref))
