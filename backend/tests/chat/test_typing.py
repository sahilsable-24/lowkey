import asyncio
import uuid

import pytest
from sqlalchemy import delete

from app.models import Conversation, ConversationMember
from app.services import typing_signal
from tests.helpers import log_in, register


@pytest.fixture
async def chat(session, client, connect):
    """Two people in a chat and a stranger, all with a live connection."""
    people = {}
    for name in ("sahil", "asha", "stranger"):
        user_id = (await register(client, name))["id"]
        await log_in(client, name)
        browser = await connect(client.cookies["access_token"])
        browser.user_id, browser.seen = user_id, []
        browser.on("typing", browser.seen.append)
        people[name] = browser
    ids = sorted(people[name].user_id for name in ("sahil", "asha"))
    conversation = Conversation(type="dm", dm_key=":".join(ids))
    session.add(conversation)
    await session.flush()
    session.add_all(
        ConversationMember(conversation_id=conversation.id, user_id=uuid.UUID(i))
        for i in ids
    )
    await session.commit()
    return str(conversation.id), people


async def settle(browser, count):
    """Wait for this many signals, and a little longer for any that shouldn't come."""
    async with asyncio.timeout(3):
        while len(browser.seen) < count:
            await asyncio.sleep(0.01)
    await asyncio.sleep(0.2)
    return browser.seen


async def test_typing_reaches_only_the_other_person(chat):
    chat_id, people = chat
    for state in (True, False):
        await people["sahil"].emit(
            "typing", {"conversation_id": chat_id, "typing": state}
        )
    who = {"conversation_id": chat_id, "user_id": people["sahil"].user_id}
    assert await settle(people["asha"], 2) == [
        who | {"typing": True},
        who | {"typing": False},
    ]
    assert people["sahil"].seen == people["stranger"].seen == []


async def test_strangers_and_nonsense_are_ignored(chat):
    chat_id, people = chat
    good = {"conversation_id": chat_id, "typing": True}
    await people["stranger"].emit("typing", good)
    # Claiming to be someone else changes nothing.
    await people["stranger"].emit("typing", good | {"user_id": people["sahil"].user_id})
    for bad in (None, "x", {}, {"conversation_id": "x", "typing": True}, (good, good)):
        await people["sahil"].emit("typing", bad)
    await people["sahil"].emit(
        "typing", {"conversation_id": str(uuid.uuid4()), "typing": True}
    )
    await people["sahil"].emit("typing", good)
    assert len(await settle(people["asha"], 1)) == 1


async def test_someone_removed_can_no_longer_be_seen_typing(chat, session):
    chat_id, people = chat
    removed = uuid.UUID(people["sahil"].user_id)
    await session.execute(
        delete(ConversationMember).where(ConversationMember.user_id == removed)
    )
    await session.commit()
    await people["sahil"].emit("typing", {"conversation_id": chat_id, "typing": True})
    assert await settle(people["asha"], 0) == []


async def test_a_flood_is_cut_off(chat):
    chat_id, people = chat
    for _ in range(typing_signal.SIGNALS + 15):
        await people["sahil"].emit("typing", {"conversation_id": chat_id, "typing": True})
    seen = await settle(people["asha"], typing_signal.SIGNALS)
    assert len(seen) == typing_signal.SIGNALS
