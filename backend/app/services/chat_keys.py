"""Who can use which keys of a chat. The keys themselves are locked."""

import uuid
from collections.abc import Collection
from typing import NamedTuple

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Conversation, ConversationKey, ConversationMember, Message


class KeyState(NamedTuple):
    # The newest key. 0 if the chat has none yet.
    number: int
    # Someone has no copy of it, because the chat is new or they just joined. Or someone
    # who left still has one.
    needs_new: bool


def can_open(user_id: uuid.UUID) -> ColumnElement[bool]:
    """Only messages since this person joined. They never get the keys to older ones."""
    first = (
        select(ConversationMember.first_key_number)
        .where(
            ConversationMember.conversation_id == Message.conversation_id,
            ConversationMember.user_id == user_id,
        )
        .correlate(Message)
        .scalar_subquery()
    )
    return Message.key_number >= first


async def key_states(
    session: AsyncSession, conversation_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, KeyState]:
    newest = (
        select(func.coalesce(func.max(ConversationKey.key_number), 0))
        .where(ConversationKey.conversation_id == Conversation.id)
        .correlate(Conversation)
        .scalar_subquery()
    )
    has_copy = (
        select(ConversationKey.user_id)
        .where(
            ConversationKey.conversation_id == Conversation.id,
            ConversationKey.user_id == ConversationMember.user_id,
            ConversationKey.key_number == newest,
        )
        .correlate(Conversation, ConversationMember)
        .exists()
    )
    someone_without = (
        select(ConversationMember.user_id)
        .where(
            ConversationMember.conversation_id == Conversation.id,
            # Someone who came back may still have a copy, from the time before.
            or_(~has_copy, ConversationMember.first_key_number > newest),
        )
        .correlate(Conversation)
        .exists()
    )
    still_in = (
        select(ConversationMember.user_id)
        .where(
            ConversationMember.conversation_id == Conversation.id,
            ConversationMember.user_id == ConversationKey.user_id,
        )
        .correlate(Conversation, ConversationKey)
        .exists()
    )
    someone_too_many = (
        select(ConversationKey.user_id)
        .where(
            ConversationKey.conversation_id == Conversation.id,
            ConversationKey.key_number == newest,
            ~still_in,
        )
        .correlate(Conversation)
        .exists()
    )
    rows = await session.execute(
        select(Conversation.id, newest, or_(someone_without, someone_too_many)).where(
            Conversation.id.in_(conversation_ids)
        )
    )
    return {chat: KeyState(number, needs_new) for chat, number, needs_new in rows}
