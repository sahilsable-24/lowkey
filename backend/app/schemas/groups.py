import uuid
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

# Everyone needs their own locked copy of the group's key, and LowKey is for a few people.
MOST_MEMBERS = 20

GroupName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)
]


class NewGroup(BaseModel):
    name: GroupName
    # Without me: I'm always in it.
    member_ids: set[uuid.UUID] = Field(min_length=1, max_length=MOST_MEMBERS - 1)


class CreatedGroup(BaseModel):
    conversation_id: uuid.UUID
