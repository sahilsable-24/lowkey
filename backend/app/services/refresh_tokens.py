"""Renewal tokens that keep a user logged in after the access token expires.

Each token works once and is swapped for a new one. Tokens descending from the same
login share a family. If a used token turns up again, someone has a copy, so the whole
family is cancelled.
"""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import RefreshToken, User

# Two browser tabs can renew at the same moment. That isn't theft, so a token that
# was swapped this recently doesn't cancel the login.
REUSE_GRACE = timedelta(seconds=10)


class InvalidRefreshToken(Exception):
    def __init__(self, cancelled_login: uuid.UUID | None = None) -> None:
        # Set when a stolen token has just caused this login to be cancelled.
        self.cancelled_login = cancelled_login


class AlreadyRefreshed(Exception):
    """Another request has just used this token; the browser has the new cookies."""


def _hash(token: str) -> str:
    # A fast hash is fine here: the token is long and random, unlike a password.
    return hashlib.sha256(token.encode()).hexdigest()


async def issue(
    session: AsyncSession,
    user_id: uuid.UUID,
    user_agent: str | None,
    family_id: uuid.UUID,
) -> str:
    """Add a new token to the session. The caller commits."""
    now = datetime.now(UTC)
    # Expired tokens are useless, so clear out this user's old ones.
    await session.execute(
        delete(RefreshToken).where(
            RefreshToken.user_id == user_id, RefreshToken.expires_at <= now
        )
    )
    token = secrets.token_urlsafe(32)
    session.add(
        RefreshToken(
            user_id=user_id,
            family_id=family_id,
            token_hash=_hash(token),
            user_agent=user_agent[:255] if user_agent else None,
            expires_at=now + timedelta(days=get_settings().refresh_token_days),
        )
    )
    return token


async def _lock_owner(session: AsyncSession, token_hash: str) -> User | None:
    # Lock the user so renewals and logouts run one at a time. Otherwise a cancelled
    # login could survive through a new token being created at the same moment.
    return await session.scalar(
        select(User)
        .join(RefreshToken, RefreshToken.user_id == User.id)
        .where(RefreshToken.token_hash == token_hash)
        .with_for_update(of=User, key_share=True)
    )


async def rotate(
    session: AsyncSession, token: str, user_agent: str | None
) -> tuple[User, str, uuid.UUID]:
    """Swap a token for a new one and commit. Also returns the login's family id."""
    token_hash = _hash(token)
    user = await _lock_owner(session, token_hash)
    if user is None:
        raise InvalidRefreshToken
    current = await session.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == token_hash)
    )
    now = datetime.now(UTC)
    if current is None or current.expires_at <= now:
        raise InvalidRefreshToken

    if current.revoked_at is not None:
        active = (
            RefreshToken.family_id == current.family_id,
            RefreshToken.revoked_at.is_(None),
        )
        if now - current.revoked_at < REUSE_GRACE and await session.scalar(
            select(RefreshToken.id).where(*active).limit(1)
        ):
            raise AlreadyRefreshed
        await session.execute(
            update(RefreshToken).where(*active).values(revoked_at=now)
        )
        await session.commit()
        raise InvalidRefreshToken(cancelled_login=current.family_id)

    current.revoked_at = now
    new_token = await issue(session, user.id, user_agent, current.family_id)
    await session.commit()
    return user, new_token, current.family_id


async def is_active(session: AsyncSession, family_id: uuid.UUID) -> bool:
    """Whether this login still exists: not logged out, cancelled or deleted."""
    found = await session.scalar(
        select(RefreshToken.id)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .limit(1)
    )
    return found is not None


async def cancel_login(session: AsyncSession, token: str) -> uuid.UUID | None:
    """Cancel every token from the same login as this one, and commit.

    Returns the login's family id, or None if the token is unknown.
    """
    token_hash = _hash(token)
    if await _lock_owner(session, token_hash) is None:
        return None
    family_id = await session.scalar(
        select(RefreshToken.family_id).where(RefreshToken.token_hash == token_hash)
    )
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    await session.commit()
    return family_id
