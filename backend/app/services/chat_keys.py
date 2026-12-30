"""Whether a chat's newest key is good for everyone in it. The keys themselves are locked."""

import uuid
from collections.abc import Collection
from typing import NamedTuple

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Conversation, ConversationKey, ConversationMember


class KeyState(NamedTuple):
    # The newest key. 0 if the chat has none yet.
    number: int
    # Someone has no copy of it: the chat is new, or they just joined.
    needs_new: bool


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
        .where(ConversationMember.conversation_id == Conversation.id, ~has_copy)
        .correlate(Conversation)
        .exists()
    )
    rows = await session.execute(
        select(Conversation.id, newest, someone_without).where(
            Conversation.id.in_(conversation_ids)
        )
    )
    return {chat: KeyState(number, needs_new) for chat, number, needs_new in rows}
