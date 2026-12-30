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
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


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
    # Everything up to here has been read. Not a foreign key: ids sort by time, so the
    # place in the chat stays right even if that message is gone.
    last_read_message_id: Mapped[uuid.UUID | None]
    # Messages locked with older keys are from before they joined.
    first_key_number: Mapped[int] = mapped_column(server_default=text("1"))
    # The signed invitation they joined with. None if they were there from the start. We
    # can't check it and don't need to: the other members' browsers do.
    proof: Mapped[dict | None] = mapped_column(JSONB)
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint(
            "role IN ('member', 'admin')", name="ck_conversation_members_role"
        ),
    )


class FormerMember(Base):
    """Someone who left a group or was removed. Has no access any more.

    The others still need their name and public keys, to check what they wrote.
    """

    __tablename__ = "former_members"

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    left_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # Someone they invited may still be here, and that has to stay checkable.
    proof: Mapped[dict | None] = mapped_column(JSONB)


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
    # These three are wiped when the message is deleted. The row stays, to show that
    # there was one.
    nonce: Mapped[str | None] = mapped_column(String(16))
    ciphertext: Mapped[str | None] = mapped_column(Text)
    signature: Mapped[str | None] = mapped_column(String(86))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(
            "num_nonnulls(nonce, ciphertext, signature)"
            " = CASE WHEN deleted_at IS NULL THEN 3 ELSE 0 END",
            name="ck_messages_deleted_is_empty",
        ),
        Index("ix_messages_conversation_id_id", "conversation_id", "id"),
        UniqueConstraint(
            "conversation_id", "sender_id", "client_id", name="uq_messages_client_id"
        ),
    )
