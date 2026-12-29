import uuid

import httpx
import pytest

from app.main import app
from tests.helpers import log_in, register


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
