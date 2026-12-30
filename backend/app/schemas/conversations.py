import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.schemas.accounts import PublicKey


def _text_of(length: int) -> StringConstraints:
    return StringConstraints(pattern=rf"^[A-Za-z0-9_-]{{{length}}}$")


Signature = Annotated[str, _text_of(86)]
Nonce = Annotated[str, _text_of(16)]


class LockedCopy(BaseModel):
    """A chat key, locked for one member."""

    user_id: uuid.UUID
    ephemeral_public: PublicKey
    locked_key: Annotated[str, _text_of(80)]
    signature: Signature


class NewConversationKey(BaseModel):
    key_number: int = Field(ge=1)
    copies: list[LockedCopy] = Field(min_length=1, max_length=500)


class MyConversationKey(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key_number: int
    created_by: uuid.UUID | None
    ephemeral_public: str
    locked_key: str
    signature: str


class NewMessage(BaseModel):
    client_id: uuid.UUID
    key_number: int = Field(ge=1)
    nonce: Nonce
    # Room for about 4,000 characters of any language.
    ciphertext: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{23,22000}$")]
    signature: Signature


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_id: uuid.UUID
    sender_id: uuid.UUID | None
    client_id: uuid.UUID
    key_number: int
    # None once the message is deleted.
    nonce: str | None
    ciphertext: str | None
    signature: str | None
    created_at: datetime
    deleted_at: datetime | None


class MessagePage(BaseModel):
    """Newest first."""

    messages: list[MessageOut]
    # Send as `before` to get the next, older page. None when there is nothing older.
    next_before: uuid.UUID | None


class ReadUpTo(BaseModel):
    message_id: uuid.UUID


class MessageRead(BaseModel):
    """Sent live: this person has read everything up to this message."""

    conversation_id: uuid.UUID
    user_id: uuid.UUID
    message_id: uuid.UUID


class TypingSignal(BaseModel):
    """Sent live by a browser whenever its user starts, keeps on or stops typing."""

    conversation_id: uuid.UUID
    typing: bool


class Typing(TypingSignal):
    """What the others in the chat get."""

    user_id: uuid.UUID


class Presence(BaseModel):
    """Sent live when someone I share a chat with comes online or leaves."""

    user_id: uuid.UUID
    online: bool


class JoinProof(BaseModel):
    """The signed invitation someone joined with, for the other browsers to check."""

    invited_by: uuid.UUID
    invite_public: str
    invite_signature: str
    nonce: str
    signature: str


class Member(BaseModel):
    id: uuid.UUID
    username: str
    display_name: str
    avatar_url: str | None
    role: str
    # The same as the chat's `created_at` for those who were there from the start.
    joined_at: datetime
    # None if they were there from the start.
    proof: JoinProof | None
    receive_public: str
    sign_public: str
    # Everything up to this message has been read. None if nothing has.
    last_read_message_id: uuid.UUID | None
    online: bool


class FormerMemberOut(BaseModel):
    """Someone who left while I was in the group, to check and name what they wrote."""

    id: uuid.UUID
    display_name: str
    receive_public: str
    sign_public: str
    left_at: datetime
    proof: JoinProof | None


class ConversationOut(BaseModel):
    id: uuid.UUID
    type: str
    name: str | None
    created_at: datetime
    members: list[Member]
    former_members: list[FormerMemberOut]
    last_message: MessageOut | None
    # False if the other person blocked me. They are never named as the reason.
    can_send: bool
    # The newest key, 0 if there is none. If someone has no copy of it, it can't be used
    # any more, and the next browser that needs one makes a new one.
    key_number: int
    needs_new_key: bool
