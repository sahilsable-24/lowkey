"""When someone joins, the group needs a new key before anyone can write again."""

import asyncio
import uuid

import pytest

from tests.friends.helpers import chats
from tests.groups.helpers import create, invite, join


@pytest.fixture
async def group(friends):
    """Sahil and Asha, with a key and one message. Ravi has a link."""
    sahil, asha, ravi = friends
    group = (await create(sahil, asha)).json()["conversation_id"]
    assert (await add_key(sahil, group, 1, sahil, asha)).status_code == 201
    assert (await send(sahil, group, 1)).status_code == 201
    ravi.token = (await invite(sahil, group)).json()["token"]
    return group


async def add_key(browser, group, number, *members):
    copies = [
        {
            "user_id": str(member.user_id),
            "ephemeral_public": "B" + "e" * 86,
            "locked_key": "k" * 80,
            "signature": "s" * 86,
        }
        for member in members
    ]
    body = {"key_number": number, "copies": copies}
    return await browser.post(f"/conversations/{group}/keys", json=body)


async def send(browser, group, number):
    body = {
        "client_id": str(uuid.uuid4()),
        "key_number": number,
        "nonce": "n" * 16,
        "ciphertext": "c" * 40,
        "signature": "s" * 86,
    }
    return await browser.post(f"/conversations/{group}/messages", json=body)


async def key_state(browser, group):
    chat = next(chat for chat in await chats(browser) if chat["id"] == group)
    return chat["key_number"], chat["needs_new_key"]


async def my_keys(browser, group):
    keys = (await browser.get(f"/conversations/{group}/keys")).json()
    return [key["key_number"] for key in keys]


async def test_a_new_group_needs_its_first_key(friends):
    sahil, asha, _ = friends
    group = (await create(sahil, asha)).json()["conversation_id"]
    assert await key_state(sahil, group) == (0, True)
    await add_key(asha, group, 1, sahil, asha)
    assert await key_state(sahil, group) == (1, False)


async def test_the_old_key_stops_working_when_someone_joins(friends, group):
    ravi = friends[2]
    await join(ravi, ravi.token)
    for person in friends:
        assert await key_state(person, group) == (1, True)
        assert (await send(person, group, 1)).status_code == 409


@pytest.mark.parametrize("maker", [0, 1, 2], ids=["admin", "member", "newcomer"])
async def test_anyone_in_it_can_make_the_new_key(friends, group, maker):
    sahil, asha, ravi = friends
    await join(ravi, ravi.token)
    # Leaving someone out is refused.
    assert (await add_key(friends[maker], group, 2, sahil, asha)).status_code == 409
    assert (await add_key(friends[maker], group, 2, *friends)).status_code == 201
    for person in friends:
        assert await key_state(person, group) == (2, False)
        assert (await send(person, group, 2)).status_code == 201
    # The newcomer never gets the older key.
    assert await my_keys(sahil, group) == [1, 2]
    assert await my_keys(ravi, group) == [2]


async def test_only_one_new_key_if_all_make_one_at_once(friends, group):
    await join(friends[2], friends[2].token)
    answers = await asyncio.gather(
        *(add_key(person, group, 2, *friends) for person in friends)
    )
    assert sorted(a.status_code for a in answers) == [201, 409, 409]


async def test_everyone_hears_about_the_new_key(friends, group, connect):
    await join(friends[2], friends[2].token)
    heard = set()
    for person in friends:
        browser = await connect(person.cookies["access_token"])
        browser.on("friends:changed", lambda *_, who=person.user_id: heard.add(who))
    await add_key(friends[2], group, 2, *friends)
    async with asyncio.timeout(3):
        while len(heard) < 3:
            await asyncio.sleep(0.01)
