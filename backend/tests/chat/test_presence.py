import asyncio
import time
import uuid

import pytest
from redis.exceptions import ConnectionError as RedisDown

from app.core.redis import redis_client
from app.models import Conversation, ConversationMember
from app.services import presence
from tests.helpers import log_in, register


@pytest.fixture
async def people(session, client):
    """Sahil and Asha share a chat. The stranger shares none."""
    ids, tokens = {}, {}
    for name in ("sahil", "asha", "stranger"):
        ids[name] = (await register(client, name))["id"]
        await log_in(client, name)
        tokens[name] = client.cookies["access_token"]
    pair = sorted((ids["sahil"], ids["asha"]))
    chat = Conversation(type="dm", dm_key=":".join(pair))
    session.add(chat)
    await session.flush()
    session.add_all(
        ConversationMember(conversation_id=chat.id, user_id=uuid.UUID(i)) for i in pair
    )
    await session.commit()
    return ids, tokens


@pytest.fixture
def watch(connect, people):
    async def _watch(name):
        browser = await connect(people[1][name])
        browser.seen = []
        browser.on("presence", browser.seen.append)
        return browser

    return _watch


async def seen(browser, count):
    """Wait for this many events, and a little longer for any that shouldn't come."""
    async with asyncio.timeout(3):
        while len(browser.seen) < count:
            await asyncio.sleep(0.01)
    await asyncio.sleep(0.25)
    return [event["online"] for event in browser.seen]


async def online_in_list(client, token):
    client.cookies.set("access_token", token)
    (chat,) = (await client.get("/conversations")).json()
    return {m["username"] for m in chat["members"] if m["online"]}


async def test_people_in_my_chats_see_me_come_and_go(client, people, watch):
    ids, tokens = people
    asha, stranger = await watch("asha"), await watch("stranger")
    await asyncio.sleep(0.2)
    assert await online_in_list(client, tokens["asha"]) == {"asha"}

    sahil = await watch("sahil")
    assert await seen(asha, 1) == [True]
    assert await online_in_list(client, tokens["asha"]) == {"asha", "sahil"}

    await sahil.disconnect()
    assert await seen(asha, 2) == [True, False]
    assert await online_in_list(client, tokens["asha"]) == {"asha"}
    assert {event["user_id"] for event in asha.seen} == {ids["sahil"]}
    assert stranger.seen == []


async def test_a_second_device_changes_nothing(people, watch):
    asha = await watch("asha")
    phone, laptop = await watch("sahil"), await watch("sahil")
    await phone.disconnect()
    assert await seen(asha, 1) == [True]
    await laptop.disconnect()
    assert await seen(asha, 2) == [True, False]


async def test_reloading_the_page_does_not_look_like_leaving(
    client, people, watch, monkeypatch
):
    monkeypatch.setattr(presence, "GRACE", 0.6)
    asha, before = await watch("asha"), await watch("sahil")
    await seen(asha, 1)
    await before.disconnect()
    await asyncio.sleep(0.2)
    # Fetching the list in the meantime mustn't show it either.
    assert await online_in_list(client, people[1]["asha"]) == {"asha", "sahil"}
    await watch("sahil")
    await asyncio.sleep(0.8)
    assert False not in await seen(asha, 1)


async def test_staying_connected_keeps_renewing(people, watch, monkeypatch):
    monkeypatch.setattr(presence, "RENEW_EVERY", 0.2)
    monkeypatch.setattr(presence, "LASTS", 1)
    asha = await watch("asha")
    await watch("sahil")
    await asyncio.sleep(1.5)
    assert await seen(asha, 1) == [True]
    assert await presence.who_is_online([uuid.UUID(people[0]["sahil"])])


async def test_connections_of_a_crashed_server_fade_out(people):
    user_id = uuid.UUID(people[0]["sahil"])
    key = f"presence:{user_id}"
    await redis_client.zadd(key, {"lost": time.time() + 0.3})
    assert await presence.who_is_online([user_id]) == {user_id}
    await asyncio.sleep(0.4)
    assert await presence.who_is_online([user_id]) == set()


async def test_without_redis_everyone_looks_offline_and_chats_still_load(
    client, people, watch, monkeypatch
):
    def down(*args, **kwargs):
        raise RedisDown("down")

    monkeypatch.setattr(presence.redis_client, "pipeline", down)
    await watch("sahil")
    assert await online_in_list(client, people[1]["asha"]) == set()


async def test_leaving_while_being_announced_does_not_lose_it(
    people, watch, monkeypatch
):
    asha = await watch("asha")
    await asyncio.sleep(0.2)  # their own announcement
    announcing, finish = asyncio.Event(), asyncio.Event()
    real = presence.contact_ids

    async def slow(*args):
        announcing.set()
        await finish.wait()
        return await real(*args)

    monkeypatch.setattr(presence, "contact_ids", slow)
    phone = await watch("sahil")
    await announcing.wait()
    # The laptop isn't news, so the phone's announcement is the only one.
    await watch("sahil")
    await phone.disconnect()
    await asyncio.sleep(0.2)
    finish.set()
    assert await seen(asha, 1) == [True]
