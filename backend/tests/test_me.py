import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from sqlalchemy import delete

from app.config import get_settings
from app.models import User
from tests.helpers import KEYS, SALT, login_code

PASSWORD = "Correct-horse-7"


async def register(client, username):
    response = await client.post(
        "/auth/register",
        json={
            "username": username,
            "email": f"{username}@example.com",
            "display_name": username,
            "login_code": login_code(PASSWORD),
            "password_salt": SALT,
            "kdf_rounds": 600_000,
            "keys": KEYS,
        },
    )
    assert response.status_code == 201
    return response.json()


async def log_in(client, username):
    response = await client.post(
        "/auth/login", json={"identifier": username, "login_code": login_code(PASSWORD)}
    )
    assert response.status_code == 200


def make_token(secret=None, algorithm="HS256", remove=(), **changes):
    now = datetime.now(UTC)
    claims = {"sub": str(uuid.uuid4()), "iat": now, "exp": now + timedelta(minutes=5)}
    claims = {k: v for k, v in (claims | changes).items() if k not in remove}
    if secret is None:
        secret = get_settings().jwt_secret.get_secret_value()
    return jwt.encode(claims, secret, algorithm=algorithm)


async def get_me(client, token):
    return await client.get("/me", headers={"cookie": f"access_token={token}"})


async def test_each_login_sees_their_own_profile(client):
    accounts = {name: await register(client, name) for name in ("sahil", "asha")}

    for name, account in accounts.items():
        await log_in(client, name)
        response = await client.get("/me")
        assert response.status_code == 200
        assert response.json() == account


async def test_not_logged_in_is_refused(client):
    response = await client.get("/me")
    assert response.status_code == 401
    assert response.json() == {"detail": "Please log in."}


async def test_our_own_valid_token_is_accepted(client):
    # Proves the refusals below fail for the reason being tested.
    account = await register(client, "sahil")
    assert (await get_me(client, make_token(sub=account["id"]))).status_code == 200


@pytest.mark.parametrize(
    "options",
    [
        {"exp": datetime(2020, 1, 1, tzinfo=UTC)},
        {"secret": "someone-elses-secret-that-is-long-enough"},
        {"secret": "", "algorithm": "none"},
        {"remove": ("exp",)},
    ],
    ids=["expired", "forged", "unsigned", "never-expires"],
)
async def test_bad_tokens_are_refused(client, options):
    account = await register(client, "sahil")
    token = make_token(sub=account["id"], **options)
    assert (await get_me(client, token)).status_code == 401


async def test_nonsense_tokens_are_refused(client):
    for token in ("garbage", "a.b.c", make_token(sub="not-an-id"), make_token()):
        assert (await get_me(client, token)).status_code == 401


async def test_deleted_account_is_locked_out(client, session):
    await register(client, "sahil")
    await log_in(client, "sahil")
    await session.execute(delete(User))
    await session.commit()
    assert (await client.get("/me")).status_code == 401
