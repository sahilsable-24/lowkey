import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, func, or_, select, update

from app.core.db import SessionDep
from app.dependencies import CurrentUser
from app.models import Conversation, ConversationMember, FriendRequest, User
from app.schemas.friends import (
    AcceptedRequest,
    FriendRequestOut,
    MyFriendRequests,
    NewFriendRequest,
)
from app.services import rate_limit
from app.services.blocking import blocks_around
from app.services.live_line import nudge_friends
from app.services.members import dm_key, one_at_a_time

router = APIRouter(prefix="/friend-requests", tags=["friends"])

# Declining means "not now": for this long, asking again doesn't reach the person.
DECLINE_LASTS = timedelta(days=7)


def _seen_with(request: FriendRequest, other: User) -> FriendRequestOut:
    return FriendRequestOut(
        id=request.id,
        user_id=other.id,
        username=other.username,
        display_name=other.display_name,
        avatar_url=other.avatar_url,
        created_at=request.created_at,
    )


@router.get("")
async def my_requests(user: CurrentUser, session: SessionDep) -> MyFriendRequests:
    """Those waiting for my answer, and those I sent."""
    received = await session.execute(
        select(FriendRequest, User)
        .join(User, User.id == FriendRequest.from_user_id)
        .where(
            FriendRequest.to_user_id == user.id, FriendRequest.declined_at.is_(None)
        )
        .order_by(FriendRequest.id.desc())
    )
    # Includes declined ones. Leaving them out would tell the sender.
    sent = await session.execute(
        select(FriendRequest, User)
        .join(User, User.id == FriendRequest.to_user_id)
        .where(
            FriendRequest.from_user_id == user.id,
            FriendRequest.hidden_from_sender.is_(False),
        )
        .order_by(FriendRequest.id.desc())
    )
    return MyFriendRequests(
        received=[_seen_with(*row) for row in received],
        sent=[_seen_with(*row) for row in sent],
    )


@router.post("")
async def send_request(
    data: NewFriendRequest, user: CurrentUser, session: SessionDep
) -> FriendRequestOut:
    """Ask someone to connect. Asking again changes nothing, with the same answer."""
    # Every try counts, or this could be used to find out which usernames exist.
    await rate_limit.hit(rate_limit.FRIEND_REQUEST, str(user.id))

    other = await session.scalar(
        select(User).where(func.lower(User.username) == data.username.lower())
    )
    if other is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nobody has that username.")
    if other.id == user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That's your own username.")

    pair = dm_key(user.id, other.id)
    await one_at_a_time(session, pair)
    blocked_by_me, blocked_me = await blocks_around(session, user.id)
    if other.id in blocked_by_me:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"You blocked {other.username}. Unblock them first.",
        )
    if await session.scalar(select(Conversation.id).where(Conversation.dm_key == pair)):
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"You already have a chat with {other.username}."
        )
    request = await session.scalar(
        select(FriendRequest).where(
            or_(
                (FriendRequest.from_user_id == user.id)
                & (FriendRequest.to_user_id == other.id),
                (FriendRequest.from_user_id == other.id)
                & (FriendRequest.to_user_id == user.id),
            )
        )
    )
    if request and request.from_user_id == other.id:
        if request.declined_at is None:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"{other.username} already asked you. Answer their request instead.",
            )
        # I declined them before and changed my mind, so mine takes its place.
        await session.delete(request)
        await session.flush()
        request = None
    declined_at = request.declined_at if request else None
    if other.id in blocked_me:
        # Counts as declined from the start, and time doesn't change that.
        declined_at = declined_at or datetime.now(UTC)
    elif declined_at and datetime.now(UTC) - declined_at >= DECLINE_LASTS:
        declined_at = None
    comes_back = None
    if request and request.hidden_from_sender:
        # To me this is a new request, so it needs a new id and time. It stays declined
        # until the time is up.
        await session.delete(request)
        await session.flush()
        request = None
    is_new = request is None
    if is_new:
        request = FriendRequest(
            from_user_id=user.id, to_user_id=other.id, declined_at=declined_at
        )
        session.add(request)
        await session.flush()
    elif request.declined_at and declined_at is None:
        # Keeps its id and time, as if it had been waiting all along. If I'm cancelling
        # it on another device right now, that wins.
        comes_back = await session.scalar(
            update(FriendRequest)
            .where(
                FriendRequest.id == request.id,
                FriendRequest.hidden_from_sender.is_(False),
            )
            .values(declined_at=None)
            .returning(FriendRequest.id)
        )
    # Declined or not, the sender gets the same answer.
    answer = _seen_with(request, other)
    await session.commit()
    if is_new:
        await nudge_friends(user.id, *([other.id] if declined_at is None else []))
    elif comes_back:
        await nudge_friends(other.id)
    return answer


def _gone() -> HTTPException:
    # The same answer whether it never existed, is gone, or belongs to others.
    return HTTPException(status.HTTP_404_NOT_FOUND, "That request is no longer there.")


@router.post("/{request_id}/accept")
async def accept_request(
    request_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> AcceptedRequest:
    """Say yes to a request I received. A chat takes its place."""
    waiting = (
        FriendRequest.id == request_id,
        FriendRequest.to_user_id == user.id,
        FriendRequest.declined_at.is_(None),
    )
    sender_id = await session.scalar(select(FriendRequest.from_user_id).where(*waiting))
    if sender_id is None:
        raise _gone()
    pair = dm_key(user.id, sender_id)
    # Or the sender asking again right now could leave a request beside the chat.
    await one_at_a_time(session, pair)
    # It may have been answered while we waited. Only one answer can remove it.
    removed = await session.scalar(
        delete(FriendRequest).where(*waiting).returning(FriendRequest.id)
    )
    if removed is None:
        raise _gone()
    chat = Conversation(type="dm", dm_key=pair, created_by=sender_id)
    session.add(chat)
    await session.flush()
    session.add_all(
        ConversationMember(conversation_id=chat.id, user_id=member)
        for member in (sender_id, user.id)
    )
    answer = AcceptedRequest(conversation_id=chat.id)
    await session.commit()
    await nudge_friends(sender_id, user.id)
    return answer


@router.post("/{request_id}/decline", status_code=status.HTTP_204_NO_CONTENT)
async def decline_request(
    request_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> None:
    """Say no to a request I received. The sender is not told."""
    declined = await session.scalar(
        update(FriendRequest)
        .where(FriendRequest.id == request_id, FriendRequest.to_user_id == user.id)
        .values(declined_at=func.coalesce(FriendRequest.declined_at, func.now()))
        .returning(FriendRequest.id)
    )
    if declined is None:
        raise _gone()
    await session.commit()
    await nudge_friends(user.id)


@router.delete("/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_request(
    request_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> None:
    """Take back a request I sent."""
    mine = (FriendRequest.id == request_id, FriendRequest.from_user_id == user.id)
    receiver_id = await session.scalar(
        delete(FriendRequest)
        .where(*mine, FriendRequest.declined_at.is_(None))
        .returning(FriendRequest.to_user_id)
    )
    if receiver_id is None:
        # A declined one is only hidden, or I could ask again and again.
        hidden = await session.scalar(
            update(FriendRequest)
            .where(
                *mine,
                FriendRequest.declined_at.is_not(None),
                FriendRequest.hidden_from_sender.is_(False),
            )
            .values(hidden_from_sender=True)
            .returning(FriendRequest.id)
        )
        if hidden is None:
            raise _gone()
    await session.commit()
    await nudge_friends(user.id, *([receiver_id] if receiver_id else []))
