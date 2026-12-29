"""The API over an SQLite in memory and a fake Redis; migrations are checked against PostgreSQL by hand."""
import re

import fakeredis.aioredis
import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from src import seeds
from src.config import settings
from src.database import Base
from src.dependencies import get_db
from src.main import app

BOSS = "boss@test.example"
PASSWORD = "correct horse"


@pytest.fixture
async def api(monkeypatch, capsys):
    """A client of a fresh installation; `api.link` — the sign-in link of the first admin from the log."""
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    sessions = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    # SQLite has no sequences, and the articles of products need one
    tables = [t for name, t in Base.metadata.tables.items() if name != "products"]
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all, tables=tables)
    monkeypatch.setattr(seeds, "AsyncSessionLocal", sessions)
    monkeypatch.setattr(settings, "ADMIN_EMAIL", BOSS)
    await seeds.seed_reference_data()
    await seeds.seed_staff()

    async def db():
        async with sessions() as s:
            yield s

    app.dependency_overrides[get_db] = db
    app.state.redis = fakeredis.aioredis.FakeRedis(decode_responses=True)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1") as client:
        client.link = re.search(r"/set-password#(\S+)", capsys.readouterr().out).group(1)
        yield client
    app.dependency_overrides.clear()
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


def branch(**x) -> dict:
    hours = {"days": [1, 2, 3, 4, 5], "start": "10:00", "end": "19:00", "lunchStart": "13:00", "lunchMinutes": 40}
    return {
        "name": "Друга", "city": "", "address": "Тестова, 1", "sign": "", "map": "", "phone": "", "messengerPhone": "",
        "pickup": True, "workshop": True, "shelf": "", "hours": hours, "transferHours": 0, **x,
    }
