"""The API over an SQLite in memory and a fake Redis; migrations are checked against PostgreSQL by hand.

TEST_DB_URL=postgresql+asyncpg://… runs the same tests on an empty PostgreSQL: its tables are dropped after every test.
"""
import os
import re

import fakeredis.aioredis
import httpx
import pytest
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.pool import StaticPool

from src import seeds
from src.config import settings
from src.database import Base
from src.dependencies import get_db
from src.main import app

BOSS = "boss@test.example"
PASSWORD = "correct horse"


# SQLite reads a column of the type «UUID» as a number, so an id like «1111…1e111…» comes back as a float
@compiles(PG_UUID, "sqlite")
def _uuid_as_text(type_, compiler, **kw) -> str:
    return "CHAR(32)"


@pytest.fixture
async def api(monkeypatch, capsys, tmp_path):
    """A client of a fresh installation; `api.link` — the sign-in link of the first admin from the log."""
    url = os.getenv("TEST_DB_URL")
    memory = {"poolclass": StaticPool, "connect_args": {"check_same_thread": False}}
    engine = create_async_engine(url) if url else create_async_engine("sqlite+aiosqlite://", **memory)
    sessions = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(seeds, "AsyncSessionLocal", sessions)
    monkeypatch.setattr(settings, "ADMIN_EMAIL", BOSS)
    monkeypatch.setattr(settings, "FILES_DIR", str(tmp_path))
    await seeds.seed_reference_data()
    await seeds.seed_staff()

    async def db():
        async with sessions() as s:
            yield s

    app.dependency_overrides[get_db] = db
    app.state.redis = fakeredis.aioredis.FakeRedis(decode_responses=True)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1") as client:
        client.sessions = sessions
        client.link = re.search(r"/set-password#(\S+)", capsys.readouterr().out).group(1)
        yield client
    app.dependency_overrides.clear()
    if url:
        async with engine.begin() as conn:
            await conn.exec_driver_sql("DROP SCHEMA public CASCADE")
            await conn.exec_driver_sql("CREATE SCHEMA public")
    await engine.dispose()


def bearer(r: httpx.Response) -> dict:
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
async def boss(api) -> dict:
    """Headers of the first admin."""
    r = await api.post("/auth/link/accept", json={"token": api.link, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return bearer(r)


def person(**x) -> dict:
    return {
        "name": "Тест", "lastname": "Тестовий", "title": "Друкар", "phone": "", "email": "p@test.example",
        "role": "prepress", "plan": "main", "scheduleId": None, "otherJob": None, "absences": [],
        "branchId": "", "extraBranchIds": [], "access": {"enabled": True}, **x,
    }


async def staff_of(api, boss, role: str) -> tuple[dict, dict]:
    e = (await api.put("/employees/new", json=person(role=role, email=f"{role}@test.example"), headers=boss)).json()
    token = (await api.post(f"/employees/{e['id']}/link", headers=boss)).json()["token"]
    return e, bearer(await api.post("/auth/link/accept", json={"token": token, "password": PASSWORD}))


def branch(**x) -> dict:
    hours = {"days": [1, 2, 3, 4, 5], "start": "10:00", "end": "19:00", "lunchStart": "13:00", "lunchMinutes": 40}
    return {
        "name": "Друга", "city": "", "address": "Тестова, 1", "sign": "", "map": "", "phone": "", "messengerPhone": "",
        "pickup": True, "workshop": True, "shelf": "", "hours": hours, "transferHours": 0, **x,
    }
