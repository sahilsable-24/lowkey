import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select, update

from app.models import RefreshToken
from tests.helpers import KEYS, SALT, login_code

ACCOUNT = {
    "username": "sahil",
    "email": "sahil@example.com",
    "display_name": "Sahil",
    "login_code": login_code("Correct-horse-7"),
    "password_salt": SALT,
    "kdf_rounds": 600_000,
    "keys": KEYS,
}


@pytest.fixture
async def account(client):
    response = await client.post("/auth/register", json=ACCOUNT)
    assert response.status_code == 201
    return response.json()


async def log_in(client) -> str:
    """Log in and return the renewal token."""
    response = await client.post(
        "/auth/login",
        json={"identifier": "sahil", "login_code": ACCOUNT["login_code"]},
    )
    assert response.status_code == 200
    client.cookies.clear()  # each test sends the exact token it means to
    return response.cookies["refresh_token"]


async def refresh(client, token):
    response = await client.post(
        "/auth/refresh", headers={"cookie": f"refresh_token={token}"}
    )
    client.cookies.clear()
    return response


async def age_used_tokens(session):
    """Pretend used tokens were swapped a minute ago, past the two-tabs allowance."""
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.revoked_at.is_not(None))
        .values(revoked_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    await session.commit()


async def test_refresh_gives_a_working_login_and_a_new_token(client, account):
    token = await log_in(client)

    response = await refresh(client, token)

    assert response.status_code == 200
    assert response.json() == account
    assert response.cookies["refresh_token"] != token
    me = await client.get(
        "/me", headers={"cookie": f"access_token={response.cookies['access_token']}"}
    )
    assert me.json() == account


async def test_can_be_renewed_again_and_again(client, account):
    token = await log_in(client)
    for _ in range(3):
        response = await refresh(client, token)
        assert response.status_code == 200
        token = response.cookies["refresh_token"]


async def test_only_a_hash_is_stored(client, session, account):
    token = await log_in(client)
    stored = await session.scalar(select(RefreshToken))
    assert len(stored.token_hash) == 64
    assert token not in stored.token_hash


async def test_reused_token_cancels_that_login_but_not_others(client, session, account):
    stolen = await log_in(client)
    other_device = await log_in(client)
    newest = (await refresh(client, stolen)).cookies["refresh_token"]
    await age_used_tokens(session)

    assert (await refresh(client, stolen)).status_code == 401
    assert (await refresh(client, newest)).status_code == 401
    assert (await refresh(client, other_device)).status_code == 200


async def test_two_tabs_renewing_together_stay_logged_in(client, account):
    token = await log_in(client)

    responses = await asyncio.gather(*[refresh(client, token) for _ in range(4)])

    assert sorted(r.status_code for r in responses) == [200, 409, 409, 409]
    winner = next(r for r in responses if r.status_code == 200)
    assert all("set-cookie" not in r.headers for r in responses if r is not winner)
    assert (await refresh(client, winner.cookies["refresh_token"])).status_code == 200


async def test_expired_token_is_refused_then_cleaned_up(client, session, account):
    token = await log_in(client)
    await session.execute(
        update(RefreshToken).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    await session.commit()

    assert (await refresh(client, token)).status_code == 401

    await log_in(client)
    count = select(func.count()).select_from(RefreshToken)
    assert await session.scalar(count) == 1


async def test_missing_or_made_up_token_is_refused(client, account):
    assert (await client.post("/auth/refresh")).status_code == 401
    assert (await refresh(client, "made-up")).status_code == 401
