import asyncio

import pytest

from app.routers import friends
from app.services.blocking import blocks_around
from tests.friends.helpers import (
    accept,
    ask,
    block,
    cancel,
    chats,
    days_pass,
    decline_all,
    lists,
    make_friends,
    unblock,
)


async def test_blocking_from_a_request_removes_it_quietly(people):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()
    await block(asha, sahil.user_id)
    assert (await lists(asha))["received"] == []
    assert (await lists(sahil))["sent"] == [request]
    # Also from another device that still shows it.
    assert (await accept(asha, request["id"])).status_code == 404


@pytest.mark.parametrize("cancels_first", [False, True], ids=["waits", "cancels"])
async def test_a_blocked_person_never_gets_through(session, people, cancels_first):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await block(asha, sahil.user_id)
    for _ in range(3):
        if cancels_first:
            sent = (await lists(sahil))["sent"]
            assert (await cancel(sahil, sent[0]["id"])).status_code == 204
            assert (await lists(sahil))["sent"] == []
        await days_pass(session, 8)
        answer = await ask(sahil, "asha")
        assert answer.status_code == 200
        assert (await lists(sahil))["sent"] == [answer.json()]
        assert (await lists(asha))["received"] == []


async def test_a_first_request_while_blocked_looks_like_any_other(people):
    sahil, asha, ravi = people
    # Blocked because of a request that was then taken back, so nothing is left of it.
    request = (await ask(sahil, "asha")).json()["id"]
    await block(asha, sahil.user_id)
    await cancel(sahil, request)
    to_asha, to_ravi = await ask(sahil, "asha"), await ask(sahil, "ravi")
    assert to_asha.status_code == to_ravi.status_code == 200
    assert to_asha.json().keys() == to_ravi.json().keys()
    assert len((await lists(sahil))["sent"]) == 2
    assert (await lists(asha))["received"] == []


async def test_unblocking_does_not_bring_the_request_back(session, people):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await block(asha, sahil.user_id)
    await days_pass(session, 8)
    await unblock(asha, sahil.user_id)
    assert (await lists(asha))["received"] == []
    # The quiet days are over, so asking again reaches her.
    await ask(sahil, "asha")
    assert len((await lists(asha))["received"]) == 1


async def test_after_unblocking_the_quiet_days_still_count(people):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await block(asha, sahil.user_id)
    await unblock(asha, sahil.user_id)
    await ask(sahil, "asha")
    assert (await lists(asha))["received"] == []
    # But she can add him at any time.
    assert (await ask(asha, "sahil")).status_code == 200
    assert len((await lists(sahil))["received"]) == 1


@pytest.mark.parametrize("have_chat", [False, True], ids=["request", "chat"])
async def test_adding_someone_i_blocked_says_so(people, have_chat):
    sahil, asha, _ = people
    if have_chat:
        await make_friends(asha, sahil, "sahil")
    else:
        await ask(asha, "sahil")
    await block(sahil, asha.user_id)
    answer = await ask(sahil, "asha")
    assert answer.status_code == 409
    assert answer.json()["detail"] == "You blocked Asha. Unblock them first."
    # The other side isn't told about the block.
    theirs = await ask(asha, "sahil")
    assert "block" not in theirs.text.lower()


async def test_blocking_while_a_request_is_being_sent(session, people, monkeypatch):
    sahil, asha, _ = people
    await ask(asha, "sahil")
    await decline_all(sahil)
    await days_pass(session, 8)
    looked = asyncio.Event()

    async def look_slowly(*args):
        found = await blocks_around(*args)
        looked.set()
        await asyncio.sleep(0.3)
        return found

    monkeypatch.setattr(friends, "blocks_around", look_slowly)
    asking = asyncio.create_task(ask(asha, "sahil"))
    async with asyncio.timeout(3):
        await looked.wait()
    # Her request saw no block yet, and isn't saved yet.
    assert (await block(sahil, asha.user_id)).status_code == 204
    assert (await asking).status_code == 200
    assert (await lists(sahil))["received"] == []


async def test_accepting_and_blocking_at_the_same_moment(people):
    sahil, asha, _ = people
    request = (await ask(asha, "sahil")).json()["id"]
    accepted, blocked = await asyncio.gather(
        accept(sahil, request), block(sahil, asha.user_id)
    )
    assert accepted.status_code in (200, 404)
    assert blocked.status_code in (204, 404)
    assert (await lists(sahil))["received"] == []
    if blocked.status_code == 204:
        assert await chats(sahil) == []
