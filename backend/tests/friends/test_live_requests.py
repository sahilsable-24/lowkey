"""Who is told to look again. A nudge to the wrong person gives a decline away."""

import asyncio

import pytest

from app.services.live_line import sio, user_room
from tests.friends.helpers import (
    accept,
    ask,
    block,
    cancel,
    days_pass,
    decline,
    decline_all,
)


@pytest.fixture
async def nudged(people, connect):
    """Call it to get who was nudged since the last time, and how often."""
    heard, ended = [], []
    names = ("sahil", "asha", "ravi")

    def listen(browser, name):
        browser.on("friends:changed", lambda *data: heard.append((name, data)))
        browser.on("end", lambda *_: ended.append(name))

    for person, name in zip(people, names, strict=True):
        listen(await connect(person.cookies["access_token"]), name)

    async def since_last_time():
        # Events arrive in order, so nothing can still be on its way after this one.
        for person in people:
            await sio.emit("end", to=user_room(person.user_id))
        async with asyncio.timeout(3):
            while len(ended) < len(people):
                await asyncio.sleep(0.01)
        assert all(data == () for _, data in heard), "a nudge must carry no details"
        result = sorted(name for name, _ in heard)
        heard.clear()
        ended.clear()
        return result

    return since_last_time


async def test_a_new_request_reaches_both_once(people, nudged):
    sahil, _, _ = people
    await ask(sahil, "asha")
    assert await nudged() == ["asha", "sahil"]
    await ask(sahil, "asha")  # nothing changed
    assert await nudged() == []


async def test_accepting_reaches_both(people, nudged):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()["id"]
    await nudged()
    await accept(asha, request)
    assert await nudged() == ["asha", "sahil"]


async def test_cancelling_a_waiting_request_reaches_both(people, nudged):
    sahil, _, _ = people
    request = (await ask(sahil, "asha")).json()["id"]
    await nudged()
    await cancel(sahil, request)
    assert await nudged() == ["asha", "sahil"]


async def test_a_decline_is_never_given_away(people, nudged):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()["id"]
    await nudged()

    await decline_all(asha)
    assert await nudged() == ["asha"]
    # From here on, only the sender's own devices hear what the sender does.
    await cancel(sahil, request)
    assert await nudged() == ["sahil"]
    await ask(sahil, "asha")
    assert await nudged() == ["sahil"]

    # Until the other person changes their mind.
    await ask(asha, "sahil")
    assert await nudged() == ["asha", "sahil"]


async def test_a_request_that_comes_back_nudges_only_the_receiver(
    session, people, nudged
):
    # The sender gets no nudge for asking twice, so one now would give the decline away.
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await decline_all(asha)
    await days_pass(session, 7)
    await nudged()
    await ask(sahil, "asha")
    assert await nudged() == ["asha"]


async def test_attempts_that_fail_reach_nobody(people, nudged):
    sahil, asha, ravi = people
    request = (await ask(sahil, "asha")).json()["id"]
    await nudged()
    for attempt in (
        ask(sahil, "nobody_here"),
        ask(sahil, "sahil"),
        ask(asha, "sahil"),
        accept(ravi, request),
        decline(ravi, request),
        cancel(ravi, request),
    ):
        assert (await attempt).is_client_error
    assert await nudged() == []


async def test_a_blocked_person_reaches_nobody(session, people, nudged):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()["id"]
    await nudged()
    await block(asha, sahil.user_id)
    assert await nudged() == ["asha"]
    await days_pass(session, 8)
    await ask(sahil, "asha")
    assert await nudged() == []
    await cancel(sahil, request)
    await ask(sahil, "asha")
    # His own devices only.
    assert await nudged() == ["sahil", "sahil"]
