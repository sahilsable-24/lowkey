"""Blocking closes the chat between two people, in both directions."""

import asyncio
import uuid

import pytest

from app.models import Conversation, ConversationMember
from app.services.live_line import sio, user_room
from tests.friends.helpers import block, chats, make_friends, unblock

REFUSED = "You can't send messages here right now."


def message():
    return {
        "client_id": str(uuid.uuid4()),
        "key_number": 1,
        "nonce": "n" * 16,
        "ciphertext": "c" * 40,
        "signature": "s" * 86,
    }


async def add_key(browser, chat, *members):
    copies = [
        {
            "user_id": str(member.user_id),
            "ephemeral_public": "B" + "e" * 86,
            "locked_key": "k" * 80,
            "signature": "s" * 86,
        }
        for member in members
    ]
    url = f"/conversations/{chat}/keys"
    response = await browser.post(url, json={"key_number": 1, "copies": copies})
    assert response.status_code == 201


async def send(browser, chat, body=None):
    url = f"/conversations/{chat}/messages"
    return await browser.post(url, json=body or message())


async def read(browser, chat, message_id):
    url = f"/conversations/{chat}/read"
    return await browser.put(url, json={"message_id": message_id})


@pytest.fixture
async def chat(people):
    """Sahil and Asha, with one message from each."""
    sahil, asha, _ = people
    chat_id = await make_friends(sahil, asha, "asha")
    await add_key(sahil, chat_id, sahil, asha)
    for browser in (sahil, asha):
        assert (await send(browser, chat_id)).status_code == 201
    return chat_id


class Live:
    """A live connection that remembers what it heard."""

    events = ("message:new", "message:read", "typing", "presence", "friends:changed")

    def __init__(self, browser, person):
        self.browser, self.person = browser, person
        self.heard, self.ended = [], 0
        for event in self.events:
            browser.on(event, lambda *_, event=event: self.heard.append(event))
        browser.on("end", self._end)

    def _end(self, *_):
        self.ended += 1

    async def since_last_time(self):
        # Events arrive in order, so nothing sent earlier is still on its way.
        before = self.ended
        await sio.emit("end", to=user_room(self.person.user_id))
        async with asyncio.timeout(3):
            while self.ended == before:
                await asyncio.sleep(0.01)
        heard, self.heard = self.heard, []
        return heard


@pytest.fixture
async def live(people, connect):
    connections = [
        Live(await connect(person.cookies["access_token"]), person)
        for person in people[:2]
    ]
    await asyncio.sleep(0.2)  # their "here"
    for one in connections:
        await one.since_last_time()
    return connections


async def test_the_chat_leaves_my_list_and_closes_for_the_other(people, chat):
    sahil, asha, _ = people
    [before] = await chats(sahil)
    assert before["can_send"] is True

    await block(sahil, asha.user_id)

    assert await chats(sahil) == []
    [seen] = await chats(asha)
    assert (seen["id"], seen["can_send"]) == (chat, False)
    # The old messages stay readable.
    page = (await asha.get(f"/conversations/{chat}/messages")).json()
    assert len(page["messages"]) == 2

    await unblock(sahil, asha.user_id)
    assert await chats(sahil) == [before]
    assert (await chats(asha))[0]["can_send"] is True


async def test_neither_can_send_until_unblocked(people, chat):
    sahil, asha, _ = people
    saved = message()
    await send(asha, chat, saved)
    await block(sahil, asha.user_id)

    for browser in (sahil, asha):
        response = await send(browser, chat)
        assert (response.status_code, response.json()["detail"]) == (403, REFUSED)
    # A retry of one that had already arrived is still confirmed.
    assert (await send(asha, chat, saved)).status_code == 201
    page = (await asha.get(f"/conversations/{chat}/messages")).json()
    assert len(page["messages"]) == 3

    await unblock(sahil, asha.user_id)
    for browser in (sahil, asha):
        assert (await send(browser, chat)).status_code == 201


async def test_if_both_blocked_one_unblocking_is_not_enough(people, chat):
    sahil, asha, _ = people
    await block(sahil, asha.user_id)
    # Blocking back is possible.
    assert (await block(asha, sahil.user_id)).status_code == 204
    assert await chats(sahil) == await chats(asha) == []
    await unblock(sahil, asha.user_id)
    assert (await chats(sahil))[0]["can_send"] is False
    assert await chats(asha) == []
    assert (await send(sahil, chat)).status_code == 403


async def test_other_chats_are_not_affected(people, chat):
    sahil, asha, ravi = people
    other = await make_friends(sahil, ravi, "ravi")
    await add_key(sahil, other, sahil, ravi)
    await block(sahil, asha.user_id)
    assert [c["id"] for c in await chats(sahil)] == [other]
    assert (await chats(ravi))[0]["can_send"] is True
    assert (await send(ravi, other)).status_code == 201


async def test_a_shared_group_stays_open(session, people, chat):
    sahil, asha, _ = people
    group = Conversation(type="group", name="Roommates")
    session.add(group)
    await session.flush()
    session.add_all(
        ConversationMember(conversation_id=group.id, user_id=person.user_id)
        for person in people
    )
    await session.commit()
    await add_key(sahil, group.id, *people)
    await block(sahil, asha.user_id)
    assert [c["type"] for c in await chats(sahil)] == ["group"]
    assert (await send(asha, group.id)).status_code == 201


async def test_nothing_live_crosses_while_blocked(people, chat, live):
    sahil, asha, _ = people
    browsers = {"sahil": live[0], "asha": live[1]}
    page = (await asha.get(f"/conversations/{chat}/messages")).json()
    newest = page["messages"][0]["id"]
    signal = {"conversation_id": chat, "typing": True}

    await block(sahil, asha.user_id)
    # Both are told to look again, because the chat closed.
    for one in live:
        assert await one.since_last_time() == ["friends:changed"]

    for person, name in ((sahil, "sahil"), (asha, "asha")):
        await browsers[name].browser.emit("typing", signal)
        assert (await read(person, chat, newest)).status_code == 204
        await asyncio.sleep(0.2)
        # Only my own reading, for my other devices.
        assert await browsers[name].since_last_time() == ["message:read"]
        other = browsers["asha" if name == "sahil" else "sahil"]
        assert await other.since_last_time() == []

    await unblock(sahil, asha.user_id)
    for one in live:
        assert await one.since_last_time() == ["friends:changed"]
    await live[1].browser.emit("typing", signal)
    await asyncio.sleep(0.2)
    assert await live[0].since_last_time() == ["typing"]


async def online(browser):
    return {
        member["username"]
        for chat in await chats(browser)
        for member in chat["members"]
        if member["online"]
    }


async def test_neither_sees_the_other_here(people, chat, live, connect):
    sahil, asha, _ = people
    assert await online(asha) == {"sahil", "Asha"}
    await block(sahil, asha.user_id)
    assert await online(asha) == {"Asha"}
    for one in live:
        await one.since_last_time()

    # Leaving isn't announced either, whichever of the two it is.
    await live[0].browser.disconnect()
    await asyncio.sleep(0.4)
    assert await live[1].since_last_time() == []
    back = Live(await connect(sahil.cookies["access_token"]), sahil)
    await asyncio.sleep(0.2)
    assert await live[1].since_last_time() == []
    await live[1].browser.disconnect()
    await asyncio.sleep(0.4)
    assert await back.since_last_time() == []


async def test_without_a_chat_only_i_am_nudged(people, live):
    sahil, asha, _ = people
    await asha.post("/friend-requests", json={"username": "sahil"})
    for one in live:
        await one.since_last_time()
    await block(sahil, asha.user_id)
    assert await live[0].since_last_time() == ["friends:changed"]
    assert await live[1].since_last_time() == []
    # Repeating it changes nothing, so nobody is nudged.
    await block(sahil, asha.user_id)
    assert await live[0].since_last_time() == []
