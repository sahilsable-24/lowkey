import uuid
from collections.abc import Iterable, Sequence

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Conversation, ConversationMember


def dm_key(one: uuid.UUID, other: uuid.UUID) -> str:
    """The same for two people whoever comes first. See `Conversation.dm_key`."""
    return ":".join(sorted([str(one), str(other)]))


async def one_at_a_time(session: AsyncSession, pair: str) -> None:
    """Between the same two people. Lasts until the transaction ends.

    Take it before touching their request, or two actions could wait for each other.
    """
    lock = func.pg_advisory_xact_lock(func.hashtextextended(pair, 0))
    await session.execute(select(lock))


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


async def friends_among(
    session: AsyncSession, me: uuid.UUID, people: Iterable[uuid.UUID]
) -> set[uuid.UUID]:
    """Those I have a chat between two with. Only sharing a group is not enough."""
    people = set(people) - {me}
    # The chat stays when someone deletes their account, but then they aren't in it.
    found = await session.scalars(
        select(ConversationMember.user_id)
        .join(Conversation, Conversation.id == ConversationMember.conversation_id)
        .where(
            Conversation.dm_key.in_([dm_key(me, one) for one in people]),
            ConversationMember.user_id.in_(people),
        )
    )
    return set(found)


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
