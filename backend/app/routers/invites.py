import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, not_, select

from app.core.db import SessionDep
from app.dependencies import CurrentUser
from app.models import Conversation, ConversationMember, InviteKey
from app.schemas.invites import CreatedInvite, InviteOut, NewInvite
from app.services import rate_limit
from app.services.invites import hash_token, new_token, still_works

router = APIRouter(prefix="/groups/{group_id}/invites", tags=["groups"])

DURATIONS = {
    "1h": timedelta(hours=1),
    "1d": timedelta(days=1),
    "7d": timedelta(days=7),
}
# Working at the same time in one group. More would be hard to keep an eye on.
MOST_INVITES = 10


async def get_my_group(
    group_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> uuid.UUID:
    """Everything about invites goes through this check: only for the group's admin."""
    role = await session.scalar(
        select(ConversationMember.role)
        .join(Conversation, Conversation.id == ConversationMember.conversation_id)
        .where(
            Conversation.id == group_id,
            Conversation.type == "group",
            ConversationMember.user_id == user.id,
        )
    )
    if role is None:
        # The same answer whether it doesn't exist or belongs to others.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Group not found.")
    if role != "admin":
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the group's admin can do this."
        )
    return group_id


MyGroup = Annotated[uuid.UUID, Depends(get_my_group)]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_invite(
    group_id: MyGroup, data: NewInvite, user: CurrentUser, session: SessionDep
) -> CreatedInvite:
    """Make a link that lets people join. Its secret part is only shown this once."""
    await rate_limit.hit(rate_limit.CREATE_INVITE, str(user.id))
    # One at a time, or two at the same moment could both be the last one allowed.
    await session.execute(
        select(Conversation.id).where(Conversation.id == group_id).with_for_update()
    )
    # Again, because I may have left while waiting, and that cancels all links.
    await get_my_group(group_id, user, session)
    # A good moment to tidy up those that no longer work.
    await session.execute(
        delete(InviteKey).where(
            InviteKey.conversation_id == group_id, not_(still_works())
        )
    )
    count = await session.scalar(
        select(func.count()).where(InviteKey.conversation_id == group_id)
    )
    if count >= MOST_INVITES:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"This group already has {MOST_INVITES} links. Cancel one first.",
        )
    token = new_token()
    invite = InviteKey(
        conversation_id=group_id,
        created_by=user.id,
        token_hash=hash_token(token),
        expires_at=datetime.now(UTC) + DURATIONS[data.lasts],
        max_uses=data.max_uses,
        sign_public=data.sign_public,
        signature=data.signature,
    )
    session.add(invite)
    await session.commit()
    await session.refresh(invite)
    details = InviteOut.model_validate(invite).model_dump()
    return CreatedInvite(**details, token=token)


@router.get("")
async def list_invites(group_id: MyGroup, session: SessionDep) -> list[InviteOut]:
    """The links that still work, newest first."""
    invites = await session.scalars(
        select(InviteKey)
        .where(InviteKey.conversation_id == group_id, still_works())
        .order_by(InviteKey.id.desc())
    )
    return [InviteOut.model_validate(invite) for invite in invites]


@router.delete("/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_invite(
    group_id: MyGroup, invite_id: uuid.UUID, session: SessionDep
) -> None:
    """The link stops working at once. Fine if it already had."""
    await session.execute(
        delete(InviteKey).where(
            InviteKey.id == invite_id, InviteKey.conversation_id == group_id
        )
    )
    await session.commit()
