"""Notifications of LiqPay and monopay. Nobody is signed in here: a notification changes nothing by itself, it only makes
the server ask the service with its own key."""
from fastapi import APIRouter, Depends, Form, Request
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_db
from src.services import acquiring, gateways

router = APIRouter(prefix="/payments/notify", tags=["payments"])


@router.post("/liqpay")
async def liqpay(data: str = Form(max_length=20_000), signature: str = Form(max_length=200), db: AsyncSession = Depends(get_db)):
    link = gateways.liqpay_order(data)
    key = await acquiring.liqpay_key(db, link) if link else None
    if link and key and gateways.liqpay_notice(key, data, signature):
        await acquiring.noticed(db, "liqpay", link_id=link)
    return {"ok": True}


@router.post("/monopay")
async def monopay(request: Request, db: AsyncSession = Depends(get_db)):
    if int(request.headers.get("content-length") or 0) <= 50_000:
        try:
            body = await request.json()
        except ValueError:
            body = None
        if isinstance(body, dict) and isinstance(body.get("invoiceId"), str):
            await acquiring.noticed(db, "monopay", invoice=body["invoiceId"][:128])
    return {"ok": True}
