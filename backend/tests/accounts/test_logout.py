import asyncio

import pytest
from sqlalchemy import func, select

from app.models import RefreshToken
from tests.helpers import KEYS, SALT, login_code

PASSWORD = "Correct-horse-7"


@pytest.fixture
async def account(client):
    response = await client.post(
        "/auth/register",
        json={
            "username": "sahil",
            "email": "sahil@example.com",
            "display_name": "Sahil",
            "login_code": login_code(PASSWORD),
            "password_salt": SALT,
            "kdf_rounds": 600_000,
            "keys": KEYS,
        },
    )
    assert response.status_code == 201


async def log_in(client):
    response = await client.post(
        "/auth/login", json={"identifier": "sahil", "login_code": login_code(PASSWORD)}
    )
    assert response.status_code == 200
    return response.cookies["refresh_token"]


async def send(client, path, token):
    client.cookies.clear()
    response = await client.post(path, headers={"cookie": f"refresh_token={token}"})
    client.cookies.clear()
    return response


async def test_logout_clears_the_browser_and_cancels_the_token(client, account):
    token = await log_in(client)
    assert (await client.get("/me")).status_code == 200

    response = await client.post("/auth/logout")

    assert response.status_code == 204
    assert not client.cookies
    assert (await client.get("/me")).status_code == 401
    # Even a copy of the token made before logging out is useless.
    assert (await send(client, "/auth/refresh", token)).status_code == 401


async def test_other_devices_stay_logged_in(client, account):
    phone = await log_in(client)
    laptop = await log_in(client)

    await send(client, "/auth/logout", phone)

    assert (await send(client, "/auth/refresh", phone)).status_code == 401
    assert (await send(client, "/auth/refresh", laptop)).status_code == 200


async def test_logout_with_an_already_swapped_token_still_works(client, account):
    old = await log_in(client)
    new = (await send(client, "/auth/refresh", old)).cookies["refresh_token"]

    await send(client, "/auth/logout", old)

    assert (await send(client, "/auth/refresh", new)).status_code == 401


async def test_logout_during_a_renewal_leaves_nothing_active(client, session, account):
    active = (
        select(func.count())
        .select_from(RefreshToken)
        .where(RefreshToken.revoked_at.is_(None))
    )
    for _ in range(5):
        token = await log_in(client)
        await asyncio.gather(
            send(client, "/auth/refresh", token), send(client, "/auth/logout", token)
        )
        assert await session.scalar(active) == 0


async def test_logging_out_twice_or_without_a_login_is_fine(client, account):
    token = await log_in(client)
    for value in (token, token, "made-up"):
        assert (await send(client, "/auth/logout", value)).status_code == 204
    assert (await client.post("/auth/logout")).status_code == 204
