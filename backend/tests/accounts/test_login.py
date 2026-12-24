import re

import jwt
import pytest
from sqlalchemy import update

from app.core.config import get_settings
from app.models import User
from app.routers import auth
from tests.helpers import KEYS, SALT, login_code

ACCOUNT = {
    "username": "Sahil",
    "email": "sahil@example.com",
    "display_name": "Sahil S",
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


async def log_in(client, identifier="Sahil", password="Correct-horse-7"):
    return await client.post(
        "/auth/login", json={"identifier": identifier, "login_code": login_code(password)}
    )


@pytest.mark.parametrize(
    "identifier", ["Sahil", "sAHIL", " sahil ", "sahil@example.com", "SAHIL@Example.com"]
)
async def test_login_with_username_or_email_in_any_case(client, account, identifier):
    response = await log_in(client, identifier)

    assert response.status_code == 200
    assert response.json() == account


async def test_login_cookie_is_protected_and_holds_a_valid_token(client, account):
    response = await log_in(client)

    cookies = [c.lower() for c in response.headers.get_list("set-cookie")]
    assert [c.split("=")[0] for c in cookies] == ["access_token", "refresh_token"]
    for cookie, max_age in zip(cookies, (15 * 60, 30 * 24 * 60 * 60)):
        assert "httponly" in cookie
        assert "samesite=lax" in cookie
        assert f"max-age={max_age};" in cookie

    claims = jwt.decode(
        response.cookies["access_token"],
        get_settings().jwt_secret.get_secret_value(),
        algorithms=["HS256"],
    )
    assert claims["sub"] == account["id"]
    assert claims["exp"] - claims["iat"] == 900


@pytest.mark.parametrize(("env", "secure"), [("production", True), ("development", False)])
async def test_cookie_is_https_only_in_production(
    client, account, monkeypatch, env, secure
):
    settings = get_settings().model_copy(update={"env": env})
    monkeypatch.setattr(auth, "get_settings", lambda: settings)

    response = await log_in(client)

    cookies = response.headers.get_list("set-cookie")
    assert len(cookies) == 2
    assert all(("; secure" in c.lower()) is secure for c in cookies)


async def test_wrong_password_and_unknown_user_look_identical(client, account):
    wrong = await log_in(client, password="wrong password")
    unknown = await log_in(client, identifier="nobody")

    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    assert "set-cookie" not in wrong.headers
    assert "set-cookie" not in unknown.headers


async def test_unknown_user_still_does_the_slow_password_check(client, monkeypatch):
    checked = []

    async def spy(password, password_hash):
        checked.append(password_hash)
        return False

    monkeypatch.setattr(auth, "verify_password", spy)
    await log_in(client, identifier="nobody")
    assert checked == [None]


async def test_damaged_stored_hash_is_a_normal_failure(client, session, account):
    await session.execute(update(User).values(password_hash="not-a-real-hash"))
    await session.commit()
    assert (await log_in(client)).status_code == 401


@pytest.mark.parametrize(
    ("identifier", "code"),
    [
        ("", login_code("x")),
        ("bad\x00name", login_code("x")),
        ("sahil", ""),
        ("sahil", "Correct-horse-7"),  # a real password is never accepted
        ("sahil", login_code("x") + "a"),
    ],
)
async def test_invalid_input_is_rejected(client, identifier, code):
    response = await client.post(
        "/auth/login", json={"identifier": identifier, "login_code": code}
    )
    assert response.status_code == 422


async def parameters(client, identifier):
    response = await client.post(
        "/auth/login/parameters", json={"identifier": identifier}
    )
    assert response.status_code == 200
    return response.json()


async def test_login_parameters_are_the_ones_from_signup(client, account):
    for identifier in ("sahil", "SAHIL", "sahil@example.com"):
        assert await parameters(client, identifier) == {
            "password_salt": SALT,
            "kdf_rounds": 600_000,
        }


async def test_unknown_accounts_get_believable_parameters(client):
    first = await parameters(client, "nobody")
    assert first == await parameters(client, "NOBODY")
    assert first["password_salt"] != (await parameters(client, "other"))["password_salt"]
    assert re.fullmatch(r"[A-Za-z0-9_-]{22}", first["password_salt"])
    assert first["kdf_rounds"] == 600_000


async def test_login_parameters_are_limited(client):
    for _ in range(60):
        await parameters(client, "nobody")
    response = await client.post(
        "/auth/login/parameters", json={"identifier": "nobody"}
    )
    assert response.status_code == 429
