import asyncio
import os
from logging.config import fileConfig

from sqlalchemy.ext.asyncio import async_engine_from_config
from sqlalchemy import pool

from alembic import context

from src.models.reference import (
    Roles, Teams, CompanyTypes, MeasurementUnits, DeliveryTypes,
    PaymentTypes, Sizes, Images, Addresses, DocumentTemplates,
    Sellers, BankRequisites,
)
from src.models.company import Companies
from src.models.user import Users, Contracts
from src.models.staff import Branches, Employees, OwnCompanies, RoleRights, Shifts, UserSessions, WorkSchedules
from src.models.product import Categories, Products, PriceMultipliers, Prices, Gallery
from src.models.cart import Cart, CartItems, CartItemProducts
from src.models.order import OrderNumbers, SuperOrders, Orders, OrderPaths, Comments
from src.models.payment import Payments
from src.models.delivery import Deliveries
from src.models.office import DictionaryRows, ExchangeRates, RateRules
from src.models.equipment import Equipment, EquipmentEvents, EquipmentFolders, StoredFiles
from src.models.nomenclature import NomGroups, NomItems, NomNodes, NomPrices
from src.models.constructor import ConstructorEvents, ConstructorProducts
from src.database import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

database_url = os.getenv("ORDER_DB_URL", "").replace(
    "postgresql://", "postgresql+asyncpg://"
)
if database_url:
    config.set_main_option("sqlalchemy.url", database_url)


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection):
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
