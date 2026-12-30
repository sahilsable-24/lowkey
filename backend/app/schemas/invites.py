import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.groups import MOST_MEMBERS


class NewInvite(BaseModel):
    lasts: Literal["1h", "1d", "7d"]
    max_uses: int = Field(ge=1, le=MOST_MEMBERS - 1)


class InviteOut(BaseModel):
    """A link as its group's admin sees it later, without the secret part."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    created_at: datetime
    expires_at: datetime
    max_uses: int
    uses: int


class CreatedInvite(InviteOut):
    # The secret part of the link. Only shown this once, because we don't keep it.
    token: str


class InviteToken(BaseModel):
    # Any text, so that a badly copied link is simply one that doesn't work.
    token: str = Field(max_length=200)


class InvitePreview(BaseModel):
    group_name: str
    member_count: int
    # Only if I'm already in the group.
    conversation_id: uuid.UUID | None


class JoinedGroup(BaseModel):
    conversation_id: uuid.UUID
