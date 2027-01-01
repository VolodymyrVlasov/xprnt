import asyncio
import json
import logging
from contextlib import asynccontextmanager

import redis.asyncio as aioredis
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from src.config import settings
from src.database import AsyncSessionLocal, engine
from src.routes import acquiring, analytics, auth, bank, branches, cash, chats, clients, constructor, designs, employees, equipment, finance, modules, nomenclature, office, orders, panel
from src.routes import baf
from src.routes import help as help_routes
from src.routes import contracts, merged, prepress, print_forms, production, references, search, shipments, stock, system, users
from src.seeds import seed_reference_data, seed_staff
from src.services.chat_worker import follow_bell, follow_mail, follow_telegram
from src.services.money_worker import follow_cash
from src.services.office import follow_nbu
from src.services.shipments import follow_parcels
from src.services.outbox import follow_outbox
from src.services.otp import OTPService
from src.services.prepress import follow_prepress
from src.services.production import follow_clock

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Redis
    redis_client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
    app.state.redis = redis_client

    # Services
    app.state.otp_service = OTPService(redis_client)

    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))
    await seed_reference_data()
    await seed_staff()
    beside = [asyncio.create_task(f(AsyncSessionLocal)) for f in (
        follow_nbu, follow_cash, follow_clock, follow_parcels, follow_bell, follow_telegram, follow_mail, follow_outbox,
        follow_prepress,
    )]
    logger.info("✅ xprnt order-service ready")
    yield

    for task in beside:
        task.cancel()
    await redis_client.aclose()


class UnicodeJSONResponse(JSONResponse):
    def render(self, content) -> bytes:
        return json.dumps(
            content,
            ensure_ascii=False,
            allow_nan=False,
            indent=None,
            separators=(",", ":"),
        ).encode("utf-8")


app = FastAPI(
    title="order-service",
    description="xprnt Order Service — manages customer print orders",
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
    json_encoders={},
)

app.router.default_response_class = UnicodeJSONResponse

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PREFIX = "/api/v1"

app.include_router(auth.router, prefix=PREFIX)
app.include_router(users.router, prefix=PREFIX)
app.include_router(baf.router, prefix=PREFIX)
app.include_router(search.router, prefix=PREFIX)
app.include_router(clients.router, prefix=PREFIX)
app.include_router(chats.router, prefix=PREFIX)
app.include_router(orders.router, prefix=PREFIX)
app.include_router(contracts.router, prefix=PREFIX)
app.include_router(merged.router, prefix=PREFIX)
app.include_router(stock.router, prefix=PREFIX)
app.include_router(analytics.router, prefix=PREFIX)
app.include_router(finance.router, prefix=PREFIX)
app.include_router(cash.router, prefix=PREFIX)
app.include_router(bank.router, prefix=PREFIX)
app.include_router(acquiring.router, prefix=PREFIX)
app.include_router(print_forms.router, prefix=PREFIX)
app.include_router(shipments.router, prefix=PREFIX)
app.include_router(employees.router, prefix=PREFIX)
app.include_router(branches.router, prefix=PREFIX)
app.include_router(production.router, prefix=PREFIX)
app.include_router(system.router, prefix=PREFIX)
app.include_router(office.router, prefix=PREFIX)
app.include_router(designs.router, prefix=PREFIX)
app.include_router(prepress.router, prefix=PREFIX)
app.include_router(modules.router, prefix=PREFIX)
app.include_router(help_routes.router, prefix=PREFIX)
app.include_router(panel.router, prefix=PREFIX)
app.include_router(equipment.router, prefix=PREFIX)
app.include_router(nomenclature.router, prefix=PREFIX)
app.include_router(constructor.router, prefix=PREFIX)
app.include_router(references.router, prefix=PREFIX)


@app.get("/health", tags=["health"])
async def health():
    return {"status": "ok", "service": "order-service"}
