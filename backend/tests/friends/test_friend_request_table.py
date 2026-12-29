"""The database itself refuses broken friend requests, whatever the code does."""

import asyncio
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from app.core.db import SessionLocal
from app.models import FriendRequest, User
from tests.helpers import SALT


@pytest.fixture
async def people(session):
    """Their ids."""
    users = [
        User(
            username=name,
            email=f"{name}@example.com",
            display_name=name,
            password_hash="x",
            password_salt=SALT,
            kdf_rounds=600_000,
        )
        for name in ("sahil", "asha", "ravi")
    ]
    session.add_all(users)
    await session.commit()
    return [user.id for user in users]


async def ask(sender, receiver, **details):
    """Each request on its own connection. Returns the rule that refused it, if any."""
    async with SessionLocal() as session:
        session.add(
            FriendRequest(from_user_id=sender, to_user_id=receiver, **details)
        )
        try:
            await session.commit()
        except IntegrityError as error:
            return error.orig.__cause__.constraint_name
    return None


async def how_many(session):
    return await session.scalar(select(func.count()).select_from(FriendRequest))


async def test_nobody_can_ask_themselves(people):
    sahil, _, _ = people
    assert await ask(sahil, sahil) == "ck_friend_requests_self"


async def test_two_people_have_one_request_whoever_asks(people):
    sahil, asha, ravi = people
    assert await ask(sahil, asha) is None
    assert await ask(sahil, asha) == "uq_friend_requests_pair"
    assert await ask(asha, sahil) == "uq_friend_requests_pair"
    # Other people are not affected.
    assert await ask(sahil, ravi) is None
    assert await ask(ravi, asha) is None


async def test_asking_each_other_at_the_same_moment_leaves_one(session, people):
    sahil, asha, _ = people
    results = await asyncio.gather(ask(sahil, asha), ask(asha, sahil))
    assert sorted(results, key=str) == [None, "uq_friend_requests_pair"]
    assert await how_many(session) == 1


async def test_a_declined_request_stops_another(people):
    sahil, asha, _ = people
    assert await ask(sahil, asha, declined_at=datetime.now(UTC)) is None
    assert await ask(sahil, asha) == "uq_friend_requests_pair"


async def test_only_declined_requests_can_be_hidden(people):
    sahil, asha, _ = people
    hidden = {"hidden_from_sender": True}
    assert await ask(sahil, asha, **hidden) == "ck_friend_requests_hidden"
    assert await ask(sahil, asha, **hidden, declined_at=datetime.now(UTC)) is None


async def test_a_removed_request_can_be_sent_again(session, people):
    sahil, asha, _ = people
    await ask(sahil, asha)
    await session.execute(delete(FriendRequest))
    await session.commit()
    assert await ask(sahil, asha) is None


@pytest.mark.parametrize("leaving", [0, 1], ids=["sender", "receiver"])
async def test_deleting_an_account_removes_its_requests(session, people, leaving):
    await ask(people[0], people[1])
    await session.execute(delete(User).where(User.id == people[leaving]))
    await session.commit()
    assert await how_many(session) == 0
