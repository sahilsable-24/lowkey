import uuid
from datetime import datetime
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass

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


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, server_default=text("uuidv7()")
    )
    type: Mapped[str] = mapped_column(String(8))
    # Both user ids, smaller first, as "id:id". Unique, so two people share one chat.
    dm_key: Mapped[str | None] = mapped_column(String(73), unique=True)
    name: Mapped[str | None] = mapped_column(String(64))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint("type IN ('dm', 'group')", name="ck_conversations_type"),
        CheckConstraint(
            "(type = 'dm') = (dm_key IS NOT NULL)", name="ck_conversations_dm_key"
        ),
    )


class ConversationMember(Base):
    __tablename__ = "conversation_members"

    # Together the primary key, so nobody can be in the same conversation twice.
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(8), server_default="member")
    muted: Mapped[bool] = mapped_column(server_default=text("false"))
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint(
            "role IN ('member', 'admin')", name="ck_conversation_members_role"
        ),
    )


class ConversationKey(Base):
    """One member's locked copy of a chat key. We can't open it."""

    __tablename__ = "conversation_keys"

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), primary_key=True
    )
    # Starts at 1. The chat gets a new key when its members change.
    key_number: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    ephemeral_public: Mapped[str] = mapped_column(String(87))
    locked_key: Mapped[str] = mapped_column(String(80))
    signature: Mapped[str] = mapped_column(String(86))


class Message(Base):
    """A message as we see it: who, where and when, but only scrambled content."""

    __tablename__ = "messages"

    # uuidv7 ids sort by time, so they also give the order of the chat.
    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, server_default=text("uuidv7()")
    )
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE")
    )
    sender_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    # Chosen by the sender. Makes retries safe, and is covered by the signature.
    client_id: Mapped[uuid.UUID]
    key_number: Mapped[int]
    nonce: Mapped[str] = mapped_column(String(16))
    ciphertext: Mapped[str] = mapped_column(Text)
    signature: Mapped[str] = mapped_column(String(86))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        Index("ix_messages_conversation_id_id", "conversation_id", "id"),
        UniqueConstraint(
            "conversation_id", "sender_id", "client_id", name="uq_messages_client_id"
        ),
    )
