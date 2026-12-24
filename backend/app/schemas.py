import re
import uuid
from datetime import datetime
from typing import Annotated

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    StringConstraints,
)
from pydantic_core import PydanticCustomError

Username = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_]+$"
    ),
]
DisplayName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=64,
        pattern=r"^[^\x00-\x1f\x7f]+$",  # no control characters
    ),
]
# Stored in lowercase so the unique constraint ignores case.
Email = Annotated[EmailStr, AfterValidator(str.lower)]


def _check_login_code(value: SecretStr) -> SecretStr:
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", value.get_secret_value()):
        raise PydanticCustomError("login_code", "Invalid login code.")
    return value


# Made from the password in the browser. The password itself is never sent to us, and the
# strict format refuses one that is sent by mistake.
LoginCode = Annotated[SecretStr, AfterValidator(_check_login_code)]
PasswordSalt = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{22}$")]
Identifier = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=255,
        pattern=r"^[^\x00-\x1f\x7f]+$",
    ),
    Field(description="Username or email"),
]


# An uncompressed P-256 public key: 65 bytes, starting with 4.
PublicKey = Annotated[str, StringConstraints(pattern=r"^B[A-Za-z0-9_-]{86}$")]
LockedKeys = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{100,2000}$")]


class NewKeys(BaseModel):
    receive_public: PublicKey
    sign_public: PublicKey
    locked_by_password: LockedKeys
    locked_by_recovery: LockedKeys


class MyKeys(BaseModel):
    """What the browser needs to unlock the user's private keys with their password."""

    model_config = ConfigDict(from_attributes=True)

    receive_public: str
    sign_public: str
    locked_by_password: str


class RegisterRequest(BaseModel):
    username: Username
    email: Email
    display_name: DisplayName
    login_code: LoginCode
    password_salt: PasswordSalt
    # Fewer rounds would make stolen data easier to guess from; far more could freeze a phone.
    kdf_rounds: int = Field(ge=600_000, le=10_000_000)
    keys: NewKeys


class LoginRequest(BaseModel):
    identifier: Identifier
    login_code: LoginCode


class LoginParametersRequest(BaseModel):
    identifier: Identifier


class LoginParameters(BaseModel):
    """What the browser needs to turn a password into a login code."""

    password_salt: str
    kdf_rounds: int


class UserPrivate(BaseModel):
    """A user as seen by themselves. Includes the email, never the password hash."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    email: str
    display_name: str
    avatar_url: str | None
    created_at: datetime


def _text_of(length: int) -> StringConstraints:
    return StringConstraints(pattern=rf"^[A-Za-z0-9_-]{{{length}}}$")


Signature = Annotated[str, _text_of(86)]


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
    nonce: Annotated[str, _text_of(16)]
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
    nonce: str
    ciphertext: str
    signature: str
    created_at: datetime


class MessagePage(BaseModel):
    """Newest first."""

    messages: list[MessageOut]
    # Send as `before` to get the next, older page. None when there is nothing older.
    next_before: uuid.UUID | None


class Member(BaseModel):
    id: uuid.UUID
    username: str
    display_name: str
    avatar_url: str | None
    role: str
    receive_public: str
    sign_public: str


class ConversationOut(BaseModel):
    id: uuid.UUID
    type: str
    name: str | None
    created_at: datetime
    members: list[Member]
    last_message: MessageOut | None
