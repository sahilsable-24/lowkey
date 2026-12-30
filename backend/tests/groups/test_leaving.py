"""Leaving a group, and being removed from it."""

import asyncio
import uuid

import pytest
from sqlalchemy import delete, func, select

from app.models import (
    Conversation,
    ConversationMember,
    FormerMember,
    InviteKey,
    Message,
)
from tests.friends.helpers import chats, make_friends
from tests.groups.helpers import (
    add_key,
    create,
    invite,
    invites,
    join,
    leave,
    remove,
    send,
)


@pytest.fixture
async def group(friends):
    """All three, with a key and a message from each. Sahil is the admin."""
    group = (await create(*friends)).json()["conversation_id"]
    await add_key(friends[2], group, 1, *friends)
    for person in friends:
        assert (await send(person, group, 1)).status_code == 201
    return group


async def see(browser, group):
    return next((chat for chat in await chats(browser) if chat["id"] == group), None)


async def roles(browser, group):
    members = (await see(browser, group))["members"]
    return {member["username"]: member["role"] for member in members}


async def count(session, table):
    return await session.scalar(select(func.count()).select_from(table))


@pytest.mark.parametrize("how", ["leaves", "is removed"])
async def test_access_ends_at_once(friends, group, how):
    sahil, asha, ravi = friends
    actor = ravi if how == "leaves" else sahil
    assert (await remove(actor, group, ravi)).status_code == 204
    assert await see(ravi, group) is None
    url = f"/conversations/{group}"
    for response in (
        await ravi.get(f"{url}/messages"),
        await ravi.get(f"{url}/keys"),
        await send(ravi, group, 1),
        await add_key(ravi, group, 2, sahil, asha),
        await leave(ravi, group),
    ):
        assert response.status_code == 404
    assert await roles(asha, group) == {"sahil": "admin", "Asha": "member"}


async def test_the_group_needs_a_new_key(friends, group):
    sahil, asha, ravi = friends
    await leave(ravi, group)
    chat = await see(asha, group)
    assert (chat["key_number"], chat["needs_new_key"]) == (1, True)
    assert (await send(asha, group, 1)).status_code == 409
    # Not with a copy for the one who left.
    assert (await add_key(asha, group, 2, *friends)).status_code == 409
    assert (await add_key(asha, group, 2, sahil, asha)).status_code == 201
    assert (await see(asha, group))["needs_new_key"] is False
    assert (await send(sahil, group, 2)).status_code == 201


async def test_the_others_can_still_check_what_they_wrote(friends, group):
    sahil, asha, ravi = friends
    before = next(
        member
        for member in (await see(asha, group))["members"]
        if member["username"] == "ravi"
    )
    await leave(ravi, group)
    [former] = (await see(asha, group))["former_members"]
    for field in ("id", "display_name", "receive_public", "sign_public"):
        assert former[field] == before[field]
    page = (await asha.get(f"/conversations/{group}/messages")).json()
    assert str(ravi.user_id) in {message["sender_id"] for message in page["messages"]}


async def test_only_the_admin_can_remove_others(friends, group):
    sahil, asha, ravi = friends
    for target in (sahil, ravi):
        assert (await remove(asha, group, target)).status_code == 403
    assert len(await roles(sahil, group)) == 3


async def test_strangers_and_private_chats(client, friends):
    sahil, asha, ravi = friends
    group = (await create(sahil, asha)).json()["conversation_id"]
    private = next(chat for chat in await chats(sahil) if chat["type"] == "dm")["id"]
    assert (await remove(ravi, group, asha)).status_code == 404
    assert (await leave(sahil, private)).status_code == 404
    assert (await leave(sahil, uuid.uuid4())).status_code == 404
    response = await client.delete(f"/groups/{group}/members/{asha.user_id}")
    assert response.status_code == 401
    # Someone who isn't in it, or not any more.
    assert (await remove(sahil, group, ravi)).status_code == 204
    assert len(await roles(sahil, group)) == 2


async def test_whoever_was_in_it_longest_becomes_admin(friends):
    sahil, asha, ravi = friends
    group = (await create(sahil, asha)).json()["conversation_id"]
    await join(ravi, (await invite(sahil, group)).json()["token"])
    await leave(sahil, group)
    assert await roles(ravi, group) == {"Asha": "admin", "ravi": "member"}
    assert (await invite(asha, group)).status_code == 201
    await leave(asha, group)
    assert await roles(ravi, group) == {"ravi": "admin"}


async def test_there_is_always_one_admin_when_several_leave_at_once(friends, group):
    sahil, asha, ravi = friends
    answers = await asyncio.gather(leave(sahil, group), leave(asha, group))
    assert [a.status_code for a in answers] == [204, 204]
    assert await roles(ravi, group) == {"ravi": "admin"}


async def test_the_last_one_takes_the_group_with_them(session, friends, group):
    answers = await asyncio.gather(*(leave(person, group) for person in friends))
    assert [a.status_code for a in answers] == [204] * 3
    groups = select(func.count()).where(Conversation.type == "group")
    assert await session.scalar(groups) == 0
    assert await count(session, Message) == await count(session, FormerMember) == 0


@pytest.mark.parametrize("how", ["leaves", "is removed", "admin leaves"])
async def test_links_that_could_be_misused_stop_working(session, friends, group, how):
    sahil, asha, ravi = friends
    token = (await invite(sahil, group)).json()["token"]
    actor, target = {
        "leaves": (ravi, ravi),
        "is removed": (sahil, ravi),
        "admin leaves": (sahil, sahil),
    }[how]
    await remove(actor, group, target)
    # Whoever left by themselves is welcome back.
    works = how == "leaves"
    assert await count(session, InviteKey) == works
    assert (await join(target, token)).status_code == (200 if works else 404)


async def test_coming_back_is_a_fresh_start(friends, group):
    sahil, asha, ravi = friends
    await leave(ravi, group)
    await add_key(sahil, group, 2, sahil, asha)
    await send(sahil, group, 2)
    await join(ravi, (await invite(sahil, group)).json()["token"])
    chat = await see(ravi, group)
    assert (chat["key_number"], chat["needs_new_key"]) == (2, True)
    assert chat["last_message"] is None and chat["former_members"] == []
    assert (await see(asha, group))["former_members"] == []
    await add_key(ravi, group, 3, *friends)
    await send(asha, group, 3)
    page = (await ravi.get(f"/conversations/{group}/messages")).json()
    assert [message["key_number"] for message in page["messages"]] == [3]


async def test_newcomers_do_not_see_who_left_before(friends):
    sahil, asha, ravi = friends
    group = (await create(sahil, asha)).json()["conversation_id"]
    token = (await invite(sahil, group)).json()["token"]
    await leave(asha, group)
    await join(ravi, token)
    assert (await see(ravi, group))["former_members"] == []
    assert len((await see(sahil, group))["former_members"]) == 1


async def test_the_private_chat_with_them_stays(friends, group):
    sahil, asha, _ = friends
    await remove(sahil, group, asha)
    assert [chat["type"] for chat in await chats(asha)] == ["dm"]


async def test_leaving_and_joining_at_once_keeps_an_admin(friends):
    sahil, asha, ravi = friends
    await make_friends(asha, ravi, "ravi")
    group = (await create(sahil, asha)).json()["conversation_id"]
    token = (await invite(sahil, group)).json()["token"]
    await leave(asha, group)
    # Either Ravi is first and becomes the admin, or the group is gone.
    joined, left = await asyncio.gather(join(ravi, token), leave(sahil, group))
    assert left.status_code == 204
    if joined.status_code == 200:
        assert await roles(ravi, group) == {"ravi": "admin"}
    else:
        assert joined.status_code == 404
        assert await see(ravi, group) is None


async def test_everyone_hears_about_it_live(friends, group, connect):
    sahil, _, ravi = friends
    heard = set()
    for person in friends:
        browser = await connect(person.cookies["access_token"])
        browser.on("friends:changed", lambda *_, who=person.user_id: heard.add(who))
    await remove(sahil, group, ravi)
    async with asyncio.timeout(3):
        while len(heard) < 3:
            await asyncio.sleep(0.01)


async def test_leaving_twice_still_needs_a_new_key(friends, group):
    """They know the key, however often they come and go."""
    sahil, asha, ravi = friends
    token = (await invite(sahil, group)).json()["token"]
    await leave(ravi, group)
    await join(ravi, token)
    assert (await send(ravi, group, 1)).status_code == 409
    await leave(ravi, group)
    chat = await see(asha, group)
    assert (chat["key_number"], chat["needs_new_key"]) == (1, True)
    assert (await send(asha, group, 1)).status_code == 409


async def test_key_numbers_are_never_used_again(friends):
    sahil, asha, ravi = friends
    group = (await create(sahil, asha)).json()["conversation_id"]
    await add_key(sahil, group, 1, sahil, asha)
    token = (await invite(sahil, group)).json()["token"]
    await leave(asha, group)
    # Only Sahil ever has this one.
    await add_key(sahil, group, 2, sahil)
    await join(ravi, token)
    token = (await invite(sahil, group)).json()["token"]
    await leave(sahil, group)
    await join(sahil, (await invite(ravi, group)).json()["token"])
    assert (await see(ravi, group))["key_number"] == 2
    assert (await add_key(ravi, group, 2, sahil, ravi)).status_code == 409
    assert (await add_key(ravi, group, 3, sahil, ravi)).status_code == 201


async def while_waiting(session, group, request, change):
    """The answer to a request that has to wait while something changes in the group."""
    await session.execute(
        select(Conversation.id).where(Conversation.id == uuid.UUID(group)).with_for_update()
    )
    waiting = asyncio.create_task(request)
    await asyncio.sleep(0.3)
    assert not waiting.done()
    await session.execute(change)
    await session.commit()
    return await waiting


def membership(statement, group, person):
    return statement.where(
        ConversationMember.conversation_id == uuid.UUID(group),
        ConversationMember.user_id == person.user_id,
    )


async def test_someone_removed_meanwhile_cannot_make_the_next_key(
    session, friends, group
):
    sahil, asha, ravi = friends
    request = add_key(ravi, group, 2, sahil, asha)
    change = membership(delete(ConversationMember), group, ravi)
    assert (await while_waiting(session, group, request, change)).status_code == 404
    assert (await see(asha, group))["key_number"] == 1


async def test_an_admin_who_leaves_meanwhile_makes_no_link(session, friends, group):
    sahil = friends[0]
    change = membership(delete(ConversationMember), group, sahil)
    answer = await while_waiting(session, group, invite(sahil, group), change)
    assert answer.status_code == 404
    assert await count(session, InviteKey) == 0
