"""Tests use their own Postgres and Redis databases, never the development ones.

With `pytest -n 4` each parallel worker gets its own pair.
"""

import asyncio
import os
import uuid
from pathlib import Path

import asyncpg
import httpx
import pytest
import socketio
import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.core.config import get_settings

_worker = os.environ.get("PYTEST_XDIST_WORKER", "")  # "gw0", "gw1", ... or empty
_number = int(_worker.removeprefix("gw")) + 1 if _worker else 0
assert _number <= 8, "use at most 8 parallel workers (Redis has 16 databases)"
TEST_DB = f"lowkey_test_{_worker}" if _worker else "lowkey_test"
TEST_REDIS_DB = 15 - _number
BACKEND = Path(__file__).resolve().parent.parent

# Must happen before anything imports app.db, which creates the engine on import.
_dev_url = make_url(str(get_settings().database_url))
_test_url = _dev_url.set(database=TEST_DB)
os.environ["DATABASE_URL"] = _test_url.render_as_string(hide_password=False)
os.environ["REDIS_URL"] = (
    make_url(str(get_settings().redis_url))
    .set(database=str(TEST_REDIS_DB))
    .render_as_string(hide_password=False)
)
os.environ["ENV"] = "test"
os.environ["JWT_SECRET"] = "test-only-secret-that-is-long-enough"
get_settings.cache_clear()

from app.core.db import SessionLocal, engine  # noqa: E402
from app.core.redis import redis_client  # noqa: E402
from app.main import app  # noqa: E402
from app.services import presence  # noqa: E402
from tests.helpers import log_in, register  # noqa: E402

presence.GRACE = 0.05  # seconds, so that tests don't have to wait

assert engine.url.database == TEST_DB, "refusing to run tests outside the test database"
assert redis_client.connection_pool.connection_kwargs["db"] == TEST_REDIS_DB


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
    await redis_client.aclose()


@pytest.fixture
async def session(connections):
    async with SessionLocal() as s:
        await s.execute(text("truncate users cascade"))
        await s.commit()
        await redis_client.flushdb()
        yield s


@pytest.fixture
async def client(session):
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture
async def people(client):
    """Three logged-in people, each with their own browser."""
    browsers = []
    for name in ("sahil", "Asha", "ravi"):
        browser = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        )
        browser.user_id = uuid.UUID((await register(browser, name))["id"])
        await log_in(browser, name)
        browsers.append(browser)
    yield browsers
    for browser in browsers:
        await browser.aclose()


@pytest.fixture(scope="session")
async def server(connections):
    """A real server on a free port, because live connections need one."""
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=0, lifespan="off", log_level="error")
    )
    running = asyncio.create_task(server.serve())
    async with asyncio.timeout(10):
        while not server.started:
            await asyncio.sleep(0.01)
    yield f"http://127.0.0.1:{server.servers[0].sockets[0].getsockname()[1]}"
    server.should_exit = True
    await running


@pytest.fixture
async def connect(server, session):
    opened, reasons = [], []

    async def _connect(token=None, **headers):
        browser = socketio.AsyncClient(reconnection=False)
        browser.on("connect_error", reasons.append)
        opened.append(browser)
        if token is not None:
            headers["Cookie"] = f"other=1; access_token={token}"
        await browser.connect(
            server, headers=headers, transports=["websocket"], wait_timeout=5
        )
        return browser

    _connect.reasons = reasons
    yield _connect
    for browser in opened:
        await browser.disconnect()
    # Let the server finish with them, so nothing runs on into the next test.
    async with asyncio.timeout(5):
        while presence._staying or presence._leaving:
            await asyncio.sleep(0.01)
