import asyncio

import pytest
from argon2 import PasswordHasher
from sqlalchemy import func, select

from app.models import User

VALID = {
    "username": "Sahil",
    "email": "sahil@example.com",
    "display_name": "Sahil S",
    "password": "Correct-horse-7",
}


async def count_users(session) -> int:
    return await session.scalar(select(func.count()).select_from(User))


async def test_register_creates_user_without_exposing_password(client, session):
    response = await client.post("/auth/register", json=VALID)

    assert response.status_code == 201
    assert set(response.json()) == {
        "id", "username", "email", "display_name", "avatar_url", "created_at",
    }
    assert response.json()["username"] == "Sahil"

    user = await session.scalar(select(User))
    assert VALID["password"] not in user.password_hash
    assert PasswordHasher().verify(user.password_hash, VALID["password"])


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
        ("password", "Short1!"),
        ("password", "Aa1!" * 32 + "a"),
    ],
)
async def test_invalid_details_are_rejected(client, session, field, value):
    response = await client.post("/auth/register", json=VALID | {field: value})

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", field]
    assert await count_users(session) == 0


@pytest.mark.parametrize(
    ("password", "message"),
    [
        ("lower-case-7", "Add a capital letter."),
        ("UPPER-CASE-7", "Add a small letter."),
        ("No-Numbers-Here", "Add a number."),
        ("NoSpecials77", "Add a special character."),
        ("Spaces do not count 7", "Add a special character."),
        ("justletters", "Add a capital letter, a number, a special character."),
        ("Password1!", "That password is too easy to guess."),
        ("P@ssw0rd123!", "That password is too easy to guess."),
    ],
)
async def test_weak_passwords_are_refused(client, session, password, message):
    response = await client.post("/auth/register", json=VALID | {"password": password})

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "password"]
    assert response.json()["detail"][0]["msg"].startswith(message)
    assert await count_users(session) == 0


@pytest.mark.parametrize("password", ["Aa1!aaaa", "My password is 7 kittens!", "Привет-7a"])
async def test_strong_passwords_are_accepted(client, password):
    response = await client.post("/auth/register", json=VALID | {"password": password})
    assert response.status_code == 201


@pytest.mark.parametrize("field", list(VALID))
async def test_missing_details_are_rejected(client, field):
    body = {k: v for k, v in VALID.items() if k != field}
    assert (await client.post("/auth/register", json=body)).status_code == 422
