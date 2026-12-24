import asyncio
import base64
import hashlib
import hmac
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.config import get_settings

ACCESS_COOKIE = "access_token"
REFRESH_COOKIE = "refresh_token"
JWT_ALGORITHM = "HS256"

_hasher = PasswordHasher()
# Checked when the account doesn't exist, so both kinds of failure take equally long.
_DUMMY_HASH = _hasher.hash("no such account")


# argon2 is deliberately slow, so run it in a thread to keep the event loop free.
async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_hasher.hash, password)


async def verify_password(password: str, password_hash: str | None) -> bool:
    try:
        await asyncio.to_thread(_hasher.verify, password_hash or _DUMMY_HASH, password)
    except (VerificationError, InvalidHashError):
        return False
    return password_hash is not None


def fake_salt(identifier: str) -> str:
    """A salt for an account that doesn't exist. Always the same, as a real one would be."""
    key = get_settings().jwt_secret.get_secret_value().encode()
    digest = hmac.digest(key, f"fake-salt:{identifier}".encode(), hashlib.sha256)
    return base64.urlsafe_b64encode(digest[:16]).decode().rstrip("=")


@dataclass(frozen=True)
class AccessToken:
    user_id: uuid.UUID
    # The refresh token family, so everything from one login can be ended together.
    login_id: uuid.UUID
    expires_at: datetime


def create_access_token(user_id: uuid.UUID, login_id: uuid.UUID) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    claims = {
        "sub": str(user_id),
        "login": str(login_id),
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(
        claims, settings.jwt_secret.get_secret_value(), algorithm=JWT_ALGORITHM
    )


def read_access_token(token: str) -> AccessToken | None:
    """Return the contents, or None if the token is fake, altered or expired."""
    try:
        claims = jwt.decode(
            token,
            get_settings().jwt_secret.get_secret_value(),
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "login", "iat", "exp"]},
        )
        return AccessToken(
            user_id=uuid.UUID(claims["sub"]),
            login_id=uuid.UUID(claims["login"]),
            expires_at=datetime.fromtimestamp(claims["exp"], UTC),
        )
    except (jwt.InvalidTokenError, ValueError, TypeError, AttributeError):
        return None
