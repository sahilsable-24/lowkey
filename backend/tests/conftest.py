"""Tests run against a separate `lowkey_test` database, never the development one."""

import asyncio
import os
from pathlib import Path

import asyncpg
import httpx
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.config import get_settings

TEST_DB = "lowkey_test"
BACKEND = Path(__file__).resolve().parent.parent

# Must happen before anything imports app.db, which creates the engine on import.
_dev_url = make_url(str(get_settings().database_url))
_test_url = _dev_url.set(database=TEST_DB)
os.environ["DATABASE_URL"] = _test_url.render_as_string(hide_password=False)
os.environ["ENV"] = "test"
os.environ["JWT_SECRET"] = "test-only-secret-that-is-long-enough"
get_settings.cache_clear()

from app.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402

assert engine.url.database == TEST_DB, "refusing to run tests outside the test database"


async def _create_test_database() -> None:
    conn = await asyncpg.connect(
        _dev_url.set(drivername="postgresql").render_as_string(hide_password=False),
        timeout=5,
    )
    try:
        if not await conn.fetchval(
            "select 1 from pg_database where datname = $1", TEST_DB
        ):
            await conn.execute(f'create database "{TEST_DB}"')
    finally:
        await conn.close()


@pytest.fixture(scope="session")
def database():
    asyncio.run(_create_test_database())
    config = Config(BACKEND / "alembic.ini")
    config.set_main_option("script_location", str(BACKEND / "migrations"))
    command.upgrade(config, "head")


@pytest.fixture(scope="session")
async def connections(database):
    # Tests share one connection pool; reconnecting for every test is slow.
    yield
    await engine.dispose()


@pytest.fixture
async def session(connections):
    async with SessionLocal() as s:
        await s.execute(text("truncate users cascade"))
        await s.commit()
        yield s


@pytest.fixture
async def client(session):
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
