import asyncio

import pytest
from sqlalchemy import func, select

from app.models import Conversation
from app.routers import friends
from tests.friends.helpers import (
    accept,
    ask,
    cancel,
    chats,
    decline,
    decline_all,
    lists,
)

NOTHING = {"received": [], "sent": []}


async def test_accepting_opens_a_chat_for_both(people):
    sahil, asha, ravi = people
    request = (await ask(sahil, "asha")).json()["id"]
    assert await chats(sahil) == []  # nothing before the yes

    response = await accept(asha, request)

    assert response.status_code == 200
    for browser in (sahil, asha):
        [chat] = await chats(browser)
        assert chat["id"] == response.json()["conversation_id"]
        assert chat["type"] == "dm" and chat["last_message"] is None
        assert {m["username"] for m in chat["members"]} == {"sahil", "Asha"}
        assert await lists(browser) == NOTHING
    assert await chats(ravi) == []


async def test_nobody_asks_again_once_they_have_a_chat(people):
    sahil, asha, _ = people
    await accept(asha, (await ask(sahil, "asha")).json()["id"])
    for browser, other in ((sahil, "asha"), (asha, "sahil")):
        response = await ask(browser, other)
        assert response.status_code == 409
        assert "already have a chat" in response.json()["detail"]


async def test_answers_that_come_too_late(people):
    sahil, asha, ravi = people
    cancelled = (await ask(sahil, "asha")).json()["id"]
    await cancel(sahil, cancelled)
    declined = (await ask(ravi, "asha")).json()["id"]
    await decline_all(asha)
    for request in (cancelled, declined):
        assert (await accept(asha, request)).status_code == 404
    assert await chats(asha) == []


async def test_changing_your_mind_after_declining(people):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await decline_all(asha)
    request = (await ask(asha, "sahil")).json()["id"]
    assert (await accept(sahil, request)).status_code == 200
    assert len(await chats(asha)) == 1


async def test_pressing_accept_many_times_opens_one_chat(session, people):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()["id"]
    results = await asyncio.gather(*(accept(asha, request) for _ in range(5)))
    assert sorted(r.status_code for r in results) == [200] + [404] * 4
    assert await session.scalar(select(func.count()).select_from(Conversation)) == 1


@pytest.mark.parametrize("other_answer", [cancel, decline])
async def test_only_one_of_two_answers_at_the_same_moment_wins(people, other_answer):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()["id"]
    who = sahil if other_answer is cancel else asha
    accepted, other = await asyncio.gather(
        accept(asha, request), other_answer(who, request)
    )
    assert sorted([accepted.is_success, other.is_success]) == [False, True]
    assert len(await chats(asha)) == (1 if accepted.is_success else 0)


async def test_asking_again_while_it_is_accepted_leaves_no_request(people):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()["id"]
    results = await asyncio.gather(
        accept(asha, request), *(ask(sahil, "asha") for _ in range(4))
    )
    assert results[0].status_code == 200
    assert {r.status_code for r in results[1:]} <= {200, 409}
    assert await lists(sahil) == await lists(asha) == NOTHING


async def test_if_opening_the_chat_fails_the_request_stays(people, monkeypatch):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()["id"]

    def broken(**_):
        raise RuntimeError("something broke halfway")

    with monkeypatch.context() as patch:
        patch.setattr(friends, "ConversationMember", broken)
        with pytest.raises(RuntimeError):
            await accept(asha, request)

    assert await chats(asha) == []
    assert (await accept(asha, request)).status_code == 200
