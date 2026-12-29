import asyncio
import uuid

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from app.models import Block, User
from tests.friends.helpers import (
    ask,
    block,
    cancel,
    decline_all,
    make_friends,
    unblock,
)


async def blocked(browser):
    response = await browser.get("/blocks")
    assert response.status_code == 200
    return [person["username"] for person in response.json()]


async def test_blocking_and_unblocking_a_friend(people):
    sahil, asha, _ = people
    await make_friends(sahil, asha, "asha")
    assert await blocked(sahil) == []

    response = await block(sahil, asha.user_id)
    assert (response.status_code, response.content) == (204, b"")
    assert (await sahil.get("/blocks")).json() == [
        {
            "user_id": str(asha.user_id),
            "username": "Asha",
            "display_name": "Asha",
            "avatar_url": None,
        }
    ]
    # The blocked person can't see it.
    assert await blocked(asha) == []

    assert (await unblock(sahil, asha.user_id)).status_code == 204
    assert await blocked(sahil) == []


@pytest.mark.parametrize("declined", [False, True], ids=["waiting", "declined"])
async def test_blocking_someone_who_asked(people, declined):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    if declined:
        await decline_all(asha)
    assert (await block(asha, sahil.user_id)).status_code == 204
    assert await blocked(asha) == ["sahil"]


async def test_strangers_cannot_be_looked_up_by_blocking(people):
    sahil, asha, _ = people
    answers = [await block(sahil, who) for who in (asha.user_id, uuid.uuid4())]
    assert {(a.status_code, a.json()["detail"]) for a in answers} == {
        (404, "Person not found.")
    }
    assert await blocked(sahil) == []


async def test_blocking_does_not_tell_whether_my_request_was_declined(people):
    sahil, asha, ravi = people
    for name in ("asha", "ravi"):
        await ask(sahil, name)
    await decline_all(asha)
    answers = [await block(sahil, one.user_id) for one in (asha, ravi)]
    assert [a.status_code for a in answers] == [404, 404]


async def test_nobody_can_block_themselves(session, people):
    sahil, asha, _ = people
    await make_friends(sahil, asha, "asha")
    assert (await block(sahil, sahil.user_id)).status_code == 404
    # And the database refuses it too.
    session.add(Block(blocker_id=sahil.user_id, blocked_id=sahil.user_id))
    with pytest.raises(IntegrityError, match="ck_blocks_self"):
        await session.flush()
    await session.rollback()


async def test_repeating_changes_nothing(session, people):
    sahil, asha, _ = people
    request = (await ask(asha, "sahil")).json()["id"]
    results = await asyncio.gather(*(block(sahil, asha.user_id) for _ in range(4)))
    assert {r.status_code for r in results} == {204}
    # Also once the request that made it possible is gone.
    await cancel(asha, request)
    assert (await block(sahil, asha.user_id)).status_code == 204
    assert await session.scalar(select(func.count()).select_from(Block)) == 1
    codes = [(await unblock(sahil, asha.user_id)).status_code for _ in range(2)]
    assert codes == [204, 204]


async def test_both_can_block_and_each_only_undoes_their_own(people):
    sahil, asha, _ = people
    await make_friends(sahil, asha, "asha")
    await block(sahil, asha.user_id)
    await block(asha, sahil.user_id)
    await unblock(sahil, asha.user_id)
    assert await blocked(sahil) == []
    assert await blocked(asha) == ["sahil"]


async def test_most_recent_first(people):
    sahil, asha, ravi = people
    await ask(asha, "sahil")
    await ask(ravi, "sahil")
    await block(sahil, asha.user_id)
    await block(sahil, ravi.user_id)
    assert await blocked(sahil) == ["ravi", "Asha"]


async def test_you_must_be_logged_in(client, people):
    someone = people[0].user_id
    for response in (
        await client.get("/blocks"),
        await block(client, someone),
        await unblock(client, someone),
    ):
        assert response.status_code == 401


@pytest.mark.parametrize("leaving", [0, 1], ids=["blocker", "blocked"])
async def test_deleting_an_account_removes_its_blocks(session, people, leaving):
    await ask(people[1], "sahil")
    await block(people[0], people[1].user_id)
    await session.execute(delete(User).where(User.id == people[leaving].user_id))
    await session.commit()
    assert await session.scalar(select(func.count()).select_from(Block)) == 0
