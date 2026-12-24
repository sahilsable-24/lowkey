import uuid
from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, server_default=text("uuidv7()")
    )
    username: Mapped[str] = mapped_column(String(32))
    email: Mapped[str] = mapped_column(String(255), unique=True)
    # The browser turns the password into a login code; this is a hash of that code.
    password_hash: Mapped[str] = mapped_column(String(255))
    # What the browser needs to make the same code again.
    password_salt: Mapped[str] = mapped_column(String(22))
    kdf_rounds: Mapped[int]
    display_name: Mapped[str] = mapped_column(String(64))
    avatar_url: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        Index("uq_users_username_lower", text("lower(username)"), unique=True),
    )


class UserKeys(Base):
    """A user's public keys, and their private keys locked so that we can't open them."""

    __tablename__ = "user_keys"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # Others use this to send the user a chat key.
    receive_public: Mapped[str] = mapped_column(String(87))
    # Others use this to check that a message really came from the user.
    sign_public: Mapped[str] = mapped_column(String(87))
    # The same private keys twice: opened by the password, or by the recovery key.
    locked_by_password: Mapped[str] = mapped_column(Text)
    locked_by_recovery: Mapped[str] = mapped_column(Text)


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, server_default=text("uuidv7()")
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    # Shared by every token that descends from the same login.
    family_id: Mapped[uuid.UUID] = mapped_column(index=True)
    # SHA-256 of the token; the token itself is never stored.
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    user_agent: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Set when the token is used, or when its login is cancelled.
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
