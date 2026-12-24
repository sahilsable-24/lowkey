import pytest
from sqlalchemy import delete, func, select

from app.models import User, UserKeys
from tests.helpers import KEYS, SALT, login_code


def signup(username, **keys):
    return {
        "username": username,
        "email": f"{username}@example.com",
        "display_name": username,
        "login_code": login_code(username),
        "password_salt": SALT,
        "kdf_rounds": 600_000,
        "keys": KEYS | keys,
    }


async def log_in(client, username):
    response = await client.post(
        "/auth/login",
        json={"identifier": username, "login_code": login_code(username)},
    )
    assert response.status_code == 200


async def test_each_user_gets_only_their_own_keys(client):
    for name in ("sahil", "asha"):
        body = signup(name, locked_by_password=name[0] * 600)
        assert (await client.post("/auth/register", json=body)).status_code == 201

    for name in ("sahil", "asha"):
        await log_in(client, name)
        assert (await client.get("/me/keys")).json() == {
            "receive_public": KEYS["receive_public"],
            "sign_public": KEYS["sign_public"],
            "locked_by_password": name[0] * 600,
        }


async def test_keys_need_a_login(client):
    assert (await client.get("/me/keys")).status_code == 401


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("receive_public", "C" + "r" * 86),
        ("sign_public", "B" + "s" * 85),
        ("locked_by_password", "p" * 99),
        ("locked_by_recovery", "q" * 2001),
        ("locked_by_recovery", "not base64! " * 20),
    ],
)
async def test_malformed_keys_are_refused(client, session, field, value):
    response = await client.post("/auth/register", json=signup("sahil", **{field: value}))
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "keys", field]
    assert await session.scalar(select(func.count()).select_from(User)) == 0


async def test_keys_go_when_the_account_does(client, session):
    await client.post("/auth/register", json=signup("sahil"))
    count = select(func.count()).select_from(UserKeys)
    assert await session.scalar(count) == 1
    await session.execute(delete(User))
    await session.commit()
    assert await session.scalar(count) == 0
