import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, exists, func, select, update

from app.core.db import SessionDep
from app.dependencies import CurrentUser
from app.models import (
    Block,
    Conversation,
    ConversationMember,
    FormerMember,
    InviteKey,
    Message,
)
from app.schemas.conversations import JoinProof
from app.schemas.groups import MOST_MEMBERS
from app.schemas.invites import InvitePreview, InviteToken, JoinedGroup, JoinWith
from app.services import rate_limit
from app.services.chat_keys import key_states
from app.services.invites import hash_token, still_works
from app.services.live_line import nudge_friends
from app.services.members import member_ids

# The secret part of a link comes in the body, because addresses end up in logs.
router = APIRouter(prefix="/invites", tags=["groups"])

# One answer for every reason, so it never says that a link existed or who blocked whom.
NO_LONGER_WORKS = HTTPException(
    status.HTTP_404_NOT_FOUND, "This invite link doesn't work any more."
)


@router.post("/look")
async def look_at_invite(
    data: InviteToken, user: CurrentUser, session: SessionDep
) -> InvitePreview:
    """What a link leads to, before joining. Doesn't use it up."""
    await rate_limit.hit(rate_limit.USE_INVITE, str(user.id))
    group_id = await _group_behind(session, data.token)
    members = await member_ids(session, group_id)
    is_member = user.id in members
    if not is_member and not await _may_use(session, data.token, user.id):
        raise NO_LONGER_WORKS
    return InvitePreview(
        group_name=await session.scalar(
            select(Conversation.name).where(Conversation.id == group_id)
        ),
        member_count=len(members),
        group_id=group_id,
        sign_public=await session.scalar(
            select(InviteKey.sign_public).where(
                InviteKey.token_hash == hash_token(data.token)
            )
        ),
        conversation_id=group_id if is_member else None,
    )


@router.post("/join")
async def join_group(
    data: JoinWith, user: CurrentUser, session: SessionDep
) -> JoinedGroup:
    """Become a member. Doing it again changes nothing and doesn't use the link again."""
    await rate_limit.hit(rate_limit.USE_INVITE, str(user.id))
    group_id = await _group_behind(session, data.token)
    # One at a time, or two at the same moment could both take the last place.
    await session.execute(
        select(Conversation.id).where(Conversation.id == group_id).with_for_update()
    )
    members = await member_ids(session, group_id)
    if user.id in members:
        return JoinedGroup(conversation_id=group_id)
    if not await _may_use(session, data.token, user.id):
        raise NO_LONGER_WORKS
    if len(members) >= MOST_MEMBERS:
        raise HTTPException(status.HTTP_409_CONFLICT, "This group is full.")
    used = await session.scalar(
        update(InviteKey)
        .where(InviteKey.token_hash == hash_token(data.token), still_works())
        .values(uses=InviteKey.uses + 1)
        .returning(InviteKey)
    )
    if used is None:
        # Cancelled just now.
        raise NO_LONGER_WORKS
    proof = JoinProof(
        invited_by=used.created_by,
        invite_public=used.sign_public,
        invite_signature=used.signature,
        nonce=data.nonce,
        signature=data.signature,
    )
    # Their old copies of keys stay, as a reminder that they know those.
    await session.execute(
        delete(FormerMember).where(
            FormerMember.conversation_id == group_id, FormerMember.user_id == user.id
        )
    )
    # Someone who was in it before starts afresh, like anyone else who joins.
    key = (await key_states(session, [group_id]))[group_id]
    # They can't read what came before, so it doesn't count as unread. Without this,
    # "Read" would also vanish from older messages, as it needs everyone.
    newest = await session.scalar(
        select(Message.id)
        .where(Message.conversation_id == group_id)
        .order_by(Message.id.desc())
        .limit(1)
    )
    session.add(
        ConversationMember(
            conversation_id=group_id,
            user_id=user.id,
            last_read_message_id=newest,
            first_key_number=key.number + 1,
            proof=proof.model_dump(mode="json"),
        )
    )
    await session.commit()
    await nudge_friends(user.id, *members)
    return JoinedGroup(conversation_id=group_id)


async def _group_behind(session: SessionDep, token: str) -> uuid.UUID:
    """Also for a used up link, so whoever joined with it can still open it."""
    group_id = await session.scalar(
        select(InviteKey.conversation_id).where(
            InviteKey.token_hash == hash_token(token)
        )
    )
    if group_id is None:
        raise NO_LONGER_WORKS
    return group_id


async def _may_use(session: SessionDep, token: str, user_id: uuid.UUID) -> bool:
    """Whether the link still works, and its maker didn't block this person."""
    blocked = exists().where(
        Block.blocker_id == InviteKey.created_by, Block.blocked_id == user_id
    )
    count = await session.scalar(
        select(func.count()).where(
            InviteKey.token_hash == hash_token(token), still_works(), ~blocked
        )
    )
    return count > 0
