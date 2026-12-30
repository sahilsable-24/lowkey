import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, func, or_, select, true, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import aliased

from app.core.db import SessionDep
from app.dependencies import CurrentUser
from app.models import (
    Conversation,
    ConversationKey,
    ConversationMember,
    FormerMember,
    Message,
    User,
    UserKeys,
)
from app.schemas.conversations import (
    ConversationOut,
    FormerMemberOut,
    Member,
    MessageOut,
    MessagePage,
    MessageRead,
    MyConversationKey,
    NewConversationKey,
    NewMessage,
    ReadUpTo,
)
from app.services import rate_limit
from app.services.blocking import blocks_around, is_closed
from app.services.chat_keys import can_open, key_states
from app.services.live_line import nudge_friends, send_to_users
from app.services.members import member_ids
from app.services.presence import who_is_online

router = APIRouter(prefix="/conversations", tags=["conversations"])


async def get_my_conversation(
    conversation_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> uuid.UUID:
    """Every route for one conversation goes through this check."""
    member = await session.get(ConversationMember, (conversation_id, user.id))
    if member is None:
        # The same answer whether it doesn't exist or belongs to others.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found.")
    return conversation_id


MyConversation = Annotated[uuid.UUID, Depends(get_my_conversation)]


@router.get("")
async def list_conversations(
    user: CurrentUser, session: SessionDep
) -> list[ConversationOut]:
    """My conversations, most recently active first. Without people I blocked."""
    by_me, of_me = await blocks_around(session, user.id)
    latest = aliased(
        Message,
        select(Message)
        .where(Message.conversation_id == Conversation.id, can_open(user.id))
        .order_by(Message.id.desc())
        .limit(1)
        .lateral(),
    )
    rows = (
        await session.execute(
            select(Conversation, latest)
            .join(
                ConversationMember,
                ConversationMember.conversation_id == Conversation.id,
            )
            .outerjoin(latest, true())
            .where(ConversationMember.user_id == user.id)
            .order_by(
                func.coalesce(latest.created_at, ConversationMember.joined_at).desc(),
                Conversation.id.desc(),
            )
        )
    ).all()

    # Before the members, so nobody can be missing from them who already has a key.
    keys_of = await key_states(session, [c.id for c, _ in rows])
    found = await session.execute(
        select(ConversationMember, User, UserKeys)
        .join(User, User.id == ConversationMember.user_id)
        .join(UserKeys, UserKeys.user_id == User.id)
        .where(ConversationMember.conversation_id.in_([c.id for c, _ in rows]))
        .order_by(ConversationMember.joined_at, User.id)
    )
    people = found.all()
    online = await who_is_online({person.id for _, person, _ in people})
    members: dict[uuid.UUID, list[Member]] = {}
    for member, person, keys in people:
        members.setdefault(member.conversation_id, []).append(
            Member(
                id=person.id,
                username=person.username,
                display_name=person.display_name,
                avatar_url=person.avatar_url,
                role=member.role,
                joined_at=member.joined_at,
                proof=member.proof,
                receive_public=keys.receive_public,
                sign_public=keys.sign_public,
                last_read_message_id=member.last_read_message_id,
                online=person.id in online - by_me - of_me,
            )
        )

    # After the members, so someone leaving right now is in at least one of the two.
    left = await session.execute(
        select(FormerMember, User, UserKeys)
        .join(User, User.id == FormerMember.user_id)
        .join(UserKeys, UserKeys.user_id == User.id)
        .join(
            ConversationMember,
            and_(
                ConversationMember.conversation_id == FormerMember.conversation_id,
                ConversationMember.user_id == user.id,
            ),
        )
        # Those from before my time are none of my business.
        .where(FormerMember.left_at > ConversationMember.joined_at)
        .order_by(FormerMember.left_at, User.id)
    )
    former: dict[uuid.UUID, list[FormerMemberOut]] = {}
    for member, person, keys in left:
        former.setdefault(member.conversation_id, []).append(
            FormerMemberOut(
                id=person.id,
                display_name=person.display_name,
                receive_public=keys.receive_public,
                sign_public=keys.sign_public,
                left_at=member.left_at,
                proof=member.proof,
            )
        )

    def is_with(conversation: Conversation, people: set[uuid.UUID]) -> bool:
        """Only for chats between two people."""
        return conversation.type == "dm" and any(
            member.id in people for member in members[conversation.id]
        )

    return [
        ConversationOut(
            id=conversation.id,
            type=conversation.type,
            name=conversation.name,
            created_at=conversation.created_at,
            members=members[conversation.id],
            former_members=former.get(conversation.id, []),
            last_message=message and MessageOut.model_validate(message),
            can_send=not is_with(conversation, of_me),
            key_number=keys_of[conversation.id].number,
            needs_new_key=keys_of[conversation.id].needs_new,
        )
        for conversation, message in rows
        if not is_with(conversation, by_me)
    ]


@router.get("/{conversation_id}/keys")
async def my_conversation_keys(
    conversation_id: MyConversation, user: CurrentUser, session: SessionDep
) -> list[MyConversationKey]:
    """My locked copies of this chat's keys, oldest first."""
    keys = await session.scalars(
        select(ConversationKey)
        .where(
            ConversationKey.conversation_id == conversation_id,
            ConversationKey.user_id == user.id,
        )
        .order_by(ConversationKey.key_number)
    )
    return [MyConversationKey.model_validate(key) for key in keys]


@router.post("/{conversation_id}/keys", status_code=status.HTTP_201_CREATED)
async def add_conversation_key(
    conversation_id: MyConversation,
    data: NewConversationKey,
    user: CurrentUser,
    session: SessionDep,
) -> None:
    """Save a chat key made by a member's browser, locked once for each member."""
    await rate_limit.hit(rate_limit.NEW_CHAT_KEY, str(user.id))
    # One at a time, so two people opening a new chat together can't make rival keys.
    await session.execute(
        select(Conversation.id)
        .where(Conversation.id == conversation_id)
        .with_for_update()
    )
    members = await member_ids(session, conversation_id)
    if user.id not in members:
        # Removed while waiting. They would know a key that is meant to shut them out.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found.")
    newest = (await key_states(session, [conversation_id]))[conversation_id].number
    if data.key_number != newest + 1:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This chat already has a newer key."
        )
    if sorted(copy.user_id for copy in data.copies) != sorted(members):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "A chat key needs one copy for each member."
        )
    session.add_all(
        ConversationKey(
            conversation_id=conversation_id,
            key_number=data.key_number,
            created_by=user.id,
            **copy.model_dump(),
        )
        for copy in data.copies
    )
    await session.commit()
    # So that they lock their next message with it.
    await nudge_friends(*members)


@router.get("/{conversation_id}/messages")
async def list_messages(
    conversation_id: MyConversation,
    user: CurrentUser,
    session: SessionDep,
    before: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> MessagePage:
    """Newest first. Someone who joined later only gets what was written since."""
    query = select(Message).where(
        Message.conversation_id == conversation_id, can_open(user.id)
    )
    if before is not None:
        query = query.where(Message.id < before)
    # One extra tells us whether there is an older page.
    found = await session.scalars(query.order_by(Message.id.desc()).limit(limit + 1))
    rows = found.all()
    page = [MessageOut.model_validate(message) for message in rows[:limit]]
    return MessagePage(
        messages=page, next_before=page[-1].id if len(rows) > limit else None
    )


@router.post("/{conversation_id}/messages", status_code=status.HTTP_201_CREATED)
async def send_message(
    conversation_id: MyConversation,
    data: NewMessage,
    user: CurrentUser,
    session: SessionDep,
) -> MessageOut:
    """Save a locked message and deliver it live to everyone in the chat.

    Sending the same `client_id` again changes nothing.
    """
    key = (await key_states(session, [conversation_id]))[conversation_id]
    # Someone who just joined couldn't read it, and someone who left still could.
    if data.key_number != key.number or key.needs_new:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Use the latest key for this chat."
        )
    message = await session.scalar(
        insert(Message)
        .values(
            conversation_id=conversation_id, sender_id=user.id, **data.model_dump()
        )
        .on_conflict_do_nothing(constraint="uq_messages_client_id")
        .returning(Message)
    )
    is_new = message is not None
    # One that was saved before the block can still be asked for again.
    if is_new and await is_closed(session, conversation_id):
        await session.rollback()
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can't send messages here right now."
        )
    if message is None:
        message = await session.scalar(
            select(Message).where(
                Message.conversation_id == conversation_id,
                Message.sender_id == user.id,
                Message.client_id == data.client_id,
            )
        )
    # Looked up for every message, so people who left stop receiving at once.
    everyone = await member_ids(session, conversation_id)
    await session.commit()

    saved = MessageOut.model_validate(message)
    if is_new:
        # The sender is included, for their other devices.
        await send_to_users(everyone, "message:new", saved)
    return saved


@router.delete("/{conversation_id}/messages/{message_id}")
async def delete_message(
    conversation_id: MyConversation,
    message_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> MessageOut:
    """Wipe my own message for everyone, and tell the chat live.

    Only an empty note that it existed stays. Deleting it again changes nothing.
    """
    message = await session.get(Message, message_id)
    if message is None or message.conversation_id != conversation_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Message not found.")
    if message.sender_id != user.id:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can only delete your own messages."
        )
    wiped = await session.scalar(
        update(Message)
        .where(Message.id == message_id, Message.deleted_at.is_(None))
        .values(nonce=None, ciphertext=None, signature=None, deleted_at=func.now())
        .returning(Message.id)
    )
    everyone = await member_ids(session, conversation_id)
    await session.commit()
    await session.refresh(message)
    deleted = MessageOut.model_validate(message)
    if wiped is not None:
        # Me too, for my other devices.
        await send_to_users(everyone, "message:deleted", deleted)
    return deleted


@router.put("/{conversation_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_read(
    conversation_id: MyConversation,
    data: ReadUpTo,
    user: CurrentUser,
    session: SessionDep,
) -> None:
    """Remember that I have read everything up to this message, and tell the chat live.

    It only moves forward, so a slower device can't make read messages unread again.
    """
    message = await session.get(Message, data.message_id)
    if message is None or message.conversation_id != conversation_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Message not found.")
    last_read = ConversationMember.last_read_message_id
    moved = await session.scalar(
        update(ConversationMember)
        .where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id == user.id,
            or_(last_read.is_(None), last_read < message.id),
        )
        .values(last_read_message_id=message.id)
        .returning(ConversationMember.user_id)
    )
    closed = await is_closed(session, conversation_id)
    everyone = [user.id] if closed else await member_ids(session, conversation_id)
    await session.commit()
    if moved is not None:
        # Me too, for my other devices.
        read = MessageRead(
            conversation_id=conversation_id, user_id=user.id, message_id=message.id
        )
        await send_to_users(everyone, "message:read", read)
