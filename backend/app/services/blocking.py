"""What blocking means for a chat between two people. It works the same both ways."""

import uuid

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import Block, Conversation, ConversationMember


async def blocks_around(
    session: AsyncSession, me: uuid.UUID
) -> tuple[set[uuid.UUID], set[uuid.UUID]]:
    """(who I blocked, who blocked me). Never show me the second one."""
    rows = await session.execute(
        select(Block.blocker_id, Block.blocked_id).where(
            or_(Block.blocker_id == me, Block.blocked_id == me)
        )
    )
    by_me, of_me = set(), set()
    for blocker, blocked in rows:
        if blocker == me:
            by_me.add(blocked)
        else:
            of_me.add(blocker)
    return by_me, of_me


async def is_closed(session: AsyncSession, conversation_id: uuid.UUID) -> bool:
    """Whether either person in this chat blocked the other. Never for groups."""
    one, other = aliased(ConversationMember), aliased(ConversationMember)
    found = await session.scalar(
        select(Block.blocker_id)
        .join(one, one.user_id == Block.blocker_id)
        .join(
            other,
            and_(
                other.user_id == Block.blocked_id,
                other.conversation_id == one.conversation_id,
            ),
        )
        .join(Conversation, Conversation.id == one.conversation_id)
        .where(Conversation.id == conversation_id, Conversation.type == "dm")
        .limit(1)
    )
    return found is not None
