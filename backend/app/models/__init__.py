"""The database tables. Import from here, so that every table is always registered."""

from app.models.base import Base
from app.models.conversations import (
    Conversation,
    ConversationKey,
    ConversationMember,
    Message,
)
from app.models.friends import FriendRequest
from app.models.users import RefreshToken, User, UserKeys

__all__ = [
    "Base",
    "Conversation",
    "ConversationKey",
    "ConversationMember",
    "FriendRequest",
    "Message",
    "RefreshToken",
    "User",
    "UserKeys",
]
