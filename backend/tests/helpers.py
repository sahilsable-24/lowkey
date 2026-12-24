import base64
import hashlib
import uuid
from datetime import UTC, datetime, timedelta

import jwt

from app.core.config import get_settings

PASSWORD = "Correct-horse-7"
SALT = "AAAAAAAAAAAAAAAAAAAAAA"
# The right shape, but not real keys. The server can't tell, and mustn't need to.
KEYS = {
    "receive_public": "B" + "r" * 86,
    "sign_public": "B" + "s" * 86,
    "locked_by_password": "p" * 600,
    "locked_by_recovery": "q" * 600,
}


def login_code(password: str) -> str:
    """A stand-in for what the browser sends. Real codes take much longer to make."""
    digest = hashlib.sha256(password.encode()).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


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
    claims = {
        "sub": str(uuid.uuid4()),
        "login": str(uuid.uuid4()),
        "iat": now,
        "exp": now + timedelta(minutes=5),
    }
    claims = {k: v for k, v in (claims | changes).items() if k not in remove}
    if secret is None:
        secret = get_settings().jwt_secret.get_secret_value()
    return jwt.encode(claims, secret, algorithm=algorithm)
