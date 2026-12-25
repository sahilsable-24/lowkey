import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ConversationMember


async def member_ids(
    session: AsyncSession, conversation_id: uuid.UUID
) -> Sequence[uuid.UUID]:
    """Everyone in the chat right now. Empty if the chat doesn't exist."""
    members = await session.scalars(
        select(ConversationMember.user_id).where(
            ConversationMember.conversation_id == conversation_id
        )
    )
    return members.all()


async def contact_ids(
    session: AsyncSession, user_id: uuid.UUID
) -> Sequence[uuid.UUID]:
    """Everyone who shares a chat with this person."""
    mine = select(ConversationMember.conversation_id).where(
        ConversationMember.user_id == user_id
    )
    others = await session.scalars(
        select(ConversationMember.user_id)
        .where(
            ConversationMember.conversation_id.in_(mine),
            ConversationMember.user_id != user_id,
        )
        .distinct()
    )
    return others.all()
