from fastapi import APIRouter, HTTPException, status

from app.core.db import SessionDep
from app.dependencies import CurrentUser
from app.models import Conversation, ConversationMember
from app.schemas.groups import CreatedGroup, NewGroup
from app.services import rate_limit
from app.services.blocking import blocks_around
from app.services.live_line import nudge_friends
from app.services.members import friends_among

router = APIRouter(prefix="/groups", tags=["groups"])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_group(
    data: NewGroup, user: CurrentUser, session: SessionDep
) -> CreatedGroup:
    """Start a group with some of my friends. I become its admin."""
    await rate_limit.hit(rate_limit.CREATE_GROUP, str(user.id))
    friends = await friends_among(session, user.id, data.member_ids)
    by_me, of_me = await blocks_around(session, user.id)
    if friends - by_me - of_me != data.member_ids:
        # Never says who or why. It could be a stranger, or someone who blocked me.
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can only add people you can chat with."
        )
    group = Conversation(type="group", name=data.name, created_by=user.id)
    session.add(group)
    await session.flush()
    session.add(
        ConversationMember(conversation_id=group.id, user_id=user.id, role="admin")
    )
    session.add_all(
        ConversationMember(conversation_id=group.id, user_id=friend)
        for friend in friends
    )
    answer = CreatedGroup(conversation_id=group.id)
    await session.commit()
    await nudge_friends(user.id, *friends)
    return answer
