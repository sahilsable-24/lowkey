import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class FriendRequest(Base):
    """Someone waiting to be let in. Accepted and cancelled requests are removed."""

    __tablename__ = "friend_requests"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, server_default=text("uuidv7()")
    )
    from_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    to_user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # Kept so the same person can't keep asking for a while. Never tell the sender.
    declined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The sender cancelled it after it was declined. To them it is gone.
    hidden_from_sender: Mapped[bool] = mapped_column(server_default=text("false"))

    __table_args__ = (
        CheckConstraint("from_user_id <> to_user_id", name="ck_friend_requests_self"),
        # Cancelling one that wasn't declined removes it instead.
        CheckConstraint(
            "declined_at IS NOT NULL OR NOT hidden_from_sender",
            name="ck_friend_requests_hidden",
        ),
        # One per two people, whoever asked, even if both ask at the same moment.
        Index(
            "uq_friend_requests_pair",
            text("least(from_user_id, to_user_id)"),
            text("greatest(from_user_id, to_user_id)"),
            unique=True,
        ),
    )


class Block(Base):
    """One person doesn't want to hear from another, who is never told."""

    __tablename__ = "blocks"

    # Together the primary key, so blocking twice is still one block. Both people can
    # block each other, which makes two.
    blocker_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    blocked_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint("blocker_id <> blocked_id", name="ck_blocks_self"),
    )
