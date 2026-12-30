import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, select

from app.core.db import SessionDep
from app.dependencies import CurrentUser
from app.models import Conversation, ConversationMember, FormerMember, InviteKey
from app.services.live_line import nudge_friends

router = APIRouter(prefix="/groups/{group_id}/members", tags=["groups"])


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def leave_or_remove(
    group_id: uuid.UUID, user_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> None:
    """Leave a group, with my own id, or remove someone from it as its admin.

    They lose access at once, and the group needs a new key before anyone writes again.
    """
    # One at a time, also with joining. Otherwise two admins could hand over to each other.
    await session.execute(
        select(Conversation.id)
        .where(Conversation.id == group_id, Conversation.type == "group")
        .with_for_update()
    )
    # Those who have been in it longest come first.
    found = await session.scalars(
        select(ConversationMember)
        .join(Conversation, Conversation.id == ConversationMember.conversation_id)
        .where(Conversation.id == group_id, Conversation.type == "group")
        .order_by(ConversationMember.joined_at, ConversationMember.user_id)
    )
    members = {member.user_id: member for member in found}
    me = members.get(user.id)
    if me is None:
        # The same answer whether it doesn't exist or belongs to others.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Group not found.")
    if user_id != user.id and me.role != "admin":
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the group's admin can do this."
        )
    leaver = members.pop(user_id, None)
    if leaver is None:
        # They were faster and left by themselves.
        return
    if not members:
        # Nobody could ever open it again.
        await session.execute(delete(Conversation).where(Conversation.id == group_id))
        await session.commit()
        await nudge_friends(user_id)
        return

    was_admin = leaver.role == "admin"
    await session.delete(leaver)
    session.add(
        FormerMember(conversation_id=group_id, user_id=user_id, proof=leaver.proof)
    )
    if was_admin and all(member.role != "admin" for member in members.values()):
        next(iter(members.values())).role = "admin"
    if user_id != user.id or was_admin:
        # Someone who was removed could come back with a link they know, and so could a
        # former admin bring others in.
        await session.execute(
            delete(InviteKey).where(InviteKey.conversation_id == group_id)
        )
    await session.commit()
    await nudge_friends(user_id, *members)
