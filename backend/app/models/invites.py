import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class InviteKey(Base):
    """A link that lets people join a group. Cancelling it removes it."""

    __tablename__ = "invite_keys"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, server_default=text("uuidv7()")
    )
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), index=True
    )
    # Goes with its maker, or nobody might be left who can cancel it.
    created_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    # Only a fingerprint, so a stolen database can't be used to join.
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # The invitation's own public key, signed by its maker. Its private key is only in the
    # link: whoever joins signs with it, so that others can tell we didn't add them.
    # Links from before this have none, and don't work any more.
    sign_public: Mapped[str | None] = mapped_column(String(87))
    signature: Mapped[str | None] = mapped_column(String(86))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    max_uses: Mapped[int]
    uses: Mapped[int] = mapped_column(server_default=text("0"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint("max_uses BETWEEN 1 AND 19", name="ck_invite_keys_max_uses"),
        # Even if many people use it at the same moment.
        CheckConstraint("uses BETWEEN 0 AND max_uses", name="ck_invite_keys_uses"),
    )
