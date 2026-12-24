import asyncio

import pytest
from argon2 import PasswordHasher
from sqlalchemy import func, select

from app.models import User
from tests.helpers import KEYS, SALT, login_code

VALID = {
    "username": "Sahil",
    "email": "sahil@example.com",
    "display_name": "Sahil S",
    "login_code": login_code("Correct-horse-7"),
    "password_salt": SALT,
    "kdf_rounds": 600_000,
    "keys": KEYS,
}


async def count_users(session) -> int:
    return await session.scalar(select(func.count()).select_from(User))


async def test_register_creates_user_without_exposing_the_login_code(client, session):
    response = await client.post("/auth/register", json=VALID)

    assert response.status_code == 201
    assert set(response.json()) == {
        "id", "username", "email", "display_name", "avatar_url", "created_at",
    }
    assert response.json()["username"] == "Sahil"

    user = await session.scalar(select(User))
    assert VALID["login_code"] not in user.password_hash
    assert PasswordHasher().verify(user.password_hash, VALID["login_code"])


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"email": "other@example.com", "username": "sAHIL"}, "username"),
        ({"username": "other", "email": "SAHIL@Example.com"}, "email"),
    ],
)
async def test_duplicates_are_rejected_in_any_case(client, session, change, message):
    await client.post("/auth/register", json=VALID)

    response = await client.post("/auth/register", json=VALID | change)

    assert response.status_code == 409
    assert message in response.json()["detail"]
    assert await count_users(session) == 1


async def test_simultaneous_signups_only_one_wins(client, session):
    responses = await asyncio.gather(
        *[
            client.post("/auth/register", json=VALID | {"email": f"u{i}@example.com"})
            for i in range(5)
        ]
    )

    assert sorted(r.status_code for r in responses) == [201, 409, 409, 409, 409]
    assert await count_users(session) == 1


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("username", "ab"),
        ("username", "a" * 33),
        ("username", "has space"),
        ("email", "not-an-email"),
        ("display_name", "   "),
        ("display_name", "bad\x00name"),
        ("login_code", "Correct-horse-7"),  # a real password is never accepted
        ("login_code", login_code("x") + "a"),
        ("password_salt", "short"),
        ("kdf_rounds", 599_999),
        ("kdf_rounds", 10_000_001),
    ],
)
async def test_invalid_details_are_rejected(client, session, field, value):
    response = await client.post("/auth/register", json=VALID | {field: value})

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", field]
    assert await count_users(session) == 0


@pytest.mark.parametrize("field", list(VALID))
async def test_missing_details_are_rejected(client, field):
    body = {k: v for k, v in VALID.items() if k != field}
    assert (await client.post("/auth/register", json=body)).status_code == 422
