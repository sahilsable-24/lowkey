"""The secret part of an invite link. Whoever has it can join the group."""

import hashlib
import secrets

from sqlalchemy import ColumnElement, and_, func

from app.models import InviteKey


def new_token() -> str:
    # 192 random bits, far too many to guess, in 32 characters.
    return secrets.token_urlsafe(24)


def hash_token(token: str) -> str:
    # A fast hash is enough: unlike a password, the token can't be guessed.
    return hashlib.sha256(token.encode()).hexdigest()


def still_works() -> ColumnElement[bool]:
    return and_(
        InviteKey.expires_at > func.now(),
        InviteKey.uses < InviteKey.max_uses,
        InviteKey.signature.is_not(None),
    )
