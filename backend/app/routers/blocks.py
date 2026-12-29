import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import SessionDep
from app.dependencies import CurrentUser
from app.models import Block, Conversation, FriendRequest, User
from app.schemas.friends import BlockedPerson
from app.services.live_line import nudge_friends
from app.services.members import contact_ids, dm_key, one_at_a_time

router = APIRouter(prefix="/blocks", tags=["friends"])


@router.get("")
async def my_blocks(user: CurrentUser, session: SessionDep) -> list[BlockedPerson]:
    """Everyone I blocked, most recent first. Never says who blocked me."""
    people = await session.scalars(
        select(User)
        .join(Block, Block.blocked_id == User.id)
        .where(Block.blocker_id == user.id)
        .order_by(Block.created_at.desc(), User.id)
    )
    return [
        BlockedPerson(
            user_id=person.id,
            username=person.username,
            display_name=person.display_name,
            avatar_url=person.avatar_url,
        )
        for person in people
    ]


async def _knows(session: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> bool:
    """Whether they share a chat with me, sent me a request, or are blocked already.

    My own requests don't count: that could tell me whether one was declined.
    """
    if other in await contact_ids(session, me):
        return True
    asked = select(FriendRequest.id).where(
        FriendRequest.from_user_id == other, FriendRequest.to_user_id == me
    )
    blocked = select(Block.blocked_id).where(
        Block.blocker_id == me, Block.blocked_id == other
    )
    return bool(await session.scalar(asked) or await session.scalar(blocked))


async def _tell(session: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> None:
    """The other person only hears of it if we have a chat, which opens or closes."""
    chat = select(Conversation.id).where(Conversation.dm_key == dm_key(me, other))
    has_chat = await session.scalar(chat) is not None
    await nudge_friends(me, *([other] if has_chat else []))


@router.put("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def block(user_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> None:
    """Blocking someone who is already blocked changes nothing."""
    if not await _knows(session, user.id, user_id):
        # Or this could be used to look up the names of strangers.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Person not found.")
    # Or a request sent right now could slip past the block.
    await one_at_a_time(session, dm_key(user.id, user_id))
    is_new = await session.scalar(
        insert(Block)
        .values(blocker_id=user.id, blocked_id=user_id)
        .on_conflict_do_nothing()
        .returning(Block.blocked_id)
    )
    if is_new:
        # Their waiting request leaves my list. Like any decline, they aren't told.
        await session.execute(
            update(FriendRequest)
            .where(
                FriendRequest.from_user_id == user_id,
                FriendRequest.to_user_id == user.id,
                FriendRequest.declined_at.is_(None),
            )
            .values(declined_at=func.now())
        )
    await session.commit()
    if is_new:
        await _tell(session, user.id, user_id)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def unblock(user_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> None:
    """Only takes back my own block. Fine if there is none."""
    removed = await session.scalar(
        delete(Block)
        .where(Block.blocker_id == user.id, Block.blocked_id == user_id)
        .returning(Block.blocked_id)
    )
    await session.commit()
    if removed:
        await _tell(session, user.id, user_id)
