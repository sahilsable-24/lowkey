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
    field_validator,
)
from pydantic_core import PydanticCustomError

from app import passwords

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


class RegisterRequest(BaseModel):
    username: Username
    email: Email
    display_name: DisplayName
    password: SecretStr = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def strong_enough(cls, value: SecretStr) -> SecretStr:
        if problem := passwords.problem(value.get_secret_value()):
            # Passed as a value, so nothing in the message is treated as a template.
            raise PydanticCustomError(
                "weak_password", "{problem}", {"problem": problem}
            )
        return value


class LoginRequest(BaseModel):
    identifier: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True,
            min_length=1,
            max_length=255,
            pattern=r"^[^\x00-\x1f\x7f]+$",
        ),
    ] = Field(description="Username or email")
    password: SecretStr = Field(min_length=1, max_length=128)


class UserPrivate(BaseModel):
    """A user as seen by themselves. Includes the email, never the password hash."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    email: str
    display_name: str
    avatar_url: str | None
    created_at: datetime
