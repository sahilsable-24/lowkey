import uuid
from datetime import datetime

from pydantic import BaseModel

from app.schemas.accounts import Username


class NewFriendRequest(BaseModel):
    username: Username


class FriendRequestOut(BaseModel):
    """A request and the other person in it. Must never show that it was declined."""

    id: uuid.UUID
    user_id: uuid.UUID
    username: str
    display_name: str
    avatar_url: str | None
    created_at: datetime


class AcceptedRequest(BaseModel):
    conversation_id: uuid.UUID


class MyFriendRequests(BaseModel):
    """Newest first."""

    received: list[FriendRequestOut]
    sent: list[FriendRequestOut]


class BlockedPerson(BaseModel):
    """Someone I blocked. Only ever shown to me."""

    user_id: uuid.UUID
    username: str
    display_name: str
    avatar_url: str | None
