"""The database itself refuses broken conversations, whatever the code above it does."""

import uuid

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from app.models import Conversation, ConversationMember, User
from tests.helpers import SALT


@pytest.fixture
async def people(session):
    users = [
        User(
            username=name,
            email=f"{name}@example.com",
            display_name=name,
            password_hash="x",
            password_salt=SALT,
            kdf_rounds=600_000,
        )
        for name in ("sahil", "asha")
    ]
    session.add_all(users)
    await session.commit()
    return users


def dm_between(a, b):
    return Conversation(type="dm", dm_key=":".join(sorted([str(a.id), str(b.id)])))


async def refuses(session, *rows):
    session.add_all(rows)
    with pytest.raises(IntegrityError) as error:
        await session.flush()
    await session.rollback()
    return error.value.orig.__cause__.constraint_name


async def test_two_people_share_one_dm(session, people):
    sahil, asha = people
    session.add(dm_between(sahil, asha))
    await session.commit()
    assert await refuses(session, dm_between(asha, sahil)) == "conversations_dm_key_key"


async def test_conversation_rules(session):
    for bad, rule in (
        (Conversation(type="channel"), "ck_conversations_type"),
        (Conversation(type="dm"), "ck_conversations_dm_key"),
        (Conversation(type="group", dm_key="a:b"), "ck_conversations_dm_key"),
    ):
        assert await refuses(session, bad) == rule


async def test_member_rules(session, people):
    group = Conversation(type="group", name="Roommates")
    session.add(group)
    await session.flush()
    session.add(ConversationMember(conversation_id=group.id, user_id=people[0].id))
    await session.commit()
    member = await session.scalar(select(ConversationMember))
    assert (member.role, member.muted) == ("member", False)
    group_id, sahil, asha = group.id, people[0].id, people[1].id
    session.expunge_all()

    for values, rule in (
        ({"user_id": sahil}, "conversation_members_pkey"),
        ({"user_id": asha, "role": "boss"}, "ck_conversation_members_role"),
        ({"user_id": uuid.uuid4()}, "conversation_members_user_id_fkey"),
    ):
        row = ConversationMember(conversation_id=group_id, **values)
        assert await refuses(session, row) == rule


async def test_deleting_an_account_keeps_the_group_for_the_others(session, people):
    sahil, asha = people
    group = Conversation(type="group", name="Roommates", created_by=sahil.id)
    session.add(group)
    await session.flush()
    session.add_all(
        ConversationMember(conversation_id=group.id, user_id=u.id) for u in people
    )
    await session.commit()

    await session.execute(delete(User).where(User.id == sahil.id))
    await session.commit()

    assert await session.scalar(select(Conversation.created_by)) is None
    left = select(ConversationMember.user_id)
    assert (await session.scalars(left)).all() == [asha.id]
    assert await session.scalar(select(func.count()).select_from(Conversation)) == 1
