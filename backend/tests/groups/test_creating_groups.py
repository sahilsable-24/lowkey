import asyncio
import uuid

import pytest
from sqlalchemy import delete, func, select

from app.models import Conversation, ConversationMember, User
from tests.friends.helpers import block, chats, make_friends

REFUSED = "You can only add people you can chat with."


async def create(browser, *members, name="Roommates"):
    ids = [str(getattr(one, "user_id", one)) for one in members]
    return await browser.post("/groups", json={"name": name, "member_ids": ids})


async def groups(browser):
    return [chat for chat in await chats(browser) if chat["type"] == "group"]


@pytest.fixture
async def friends(people):
    """Sahil is friends with Asha and Ravi, who don't know each other."""
    sahil, asha, ravi = people
    await make_friends(sahil, asha, "asha")
    await make_friends(sahil, ravi, "ravi")
    return people


async def test_everyone_gets_the_group_and_only_i_am_admin(friends):
    sahil, asha, ravi = friends
    response = await create(sahil, asha, ravi, name="  Roommates ")
    assert response.status_code == 201
    for person in friends:
        [group] = await groups(person)
        assert group["id"] == response.json()["conversation_id"]
        assert (group["name"], group["can_send"]) == ("Roommates", True)
        assert {m["username"]: m["role"] for m in group["members"]} == {
            "sahil": "admin",
            "Asha": "member",
            "ravi": "member",
        }


async def test_only_friends_can_be_added(session, friends):
    sahil, asha, ravi = friends
    await create(sahil, asha, ravi)
    # Sharing a group doesn't make them friends. Nor is anyone added if one is refused.
    for browser, members in (
        (asha, [ravi]),
        (asha, [sahil, ravi]),
        (sahil, [asha, uuid.uuid4()]),
        (sahil, [asha, sahil]),
    ):
        response = await create(browser, *members)
        assert (response.status_code, response.json()["detail"]) == (403, REFUSED)
    count = select(func.count()).where(Conversation.type == "group")
    assert await session.scalar(count) == 1


@pytest.mark.parametrize("i_blocked", [True, False], ids=["by me", "by them"])
async def test_a_block_either_way_gives_the_same_refusal(friends, i_blocked):
    sahil, asha, ravi = friends
    blocker, blocked = (sahil, asha) if i_blocked else (asha, sahil)
    await block(blocker, blocked.user_id)
    response = await create(sahil, asha, ravi)
    assert (response.status_code, response.json()["detail"]) == (403, REFUSED)


async def test_a_friend_who_deleted_their_account_is_refused(session, friends):
    sahil, asha, _ = friends
    await session.execute(delete(User).where(User.id == asha.user_id))
    await session.commit()
    assert (await create(sahil, asha)).status_code == 403


async def test_name_and_size_are_checked(session, friends):
    sahil, asha, _ = friends
    for name in ("", "   ", "x" * 65):
        assert (await create(sahil, asha, name=name)).status_code == 422
    assert (await create(sahil)).status_code == 422
    # Nineteen others and me is the most.
    assert (await create(sahil, *(uuid.uuid4() for _ in range(20)))).status_code == 422
    assert (await create(sahil, *(uuid.uuid4() for _ in range(19)))).status_code == 403
    # The same person twice is still one person.
    assert (await create(sahil, asha, asha)).status_code == 201
    [group] = await groups(sahil)
    members = select(func.count()).where(
        ConversationMember.conversation_id == uuid.UUID(group["id"])
    )
    assert await session.scalar(members) == 2


async def test_you_must_be_logged_in(client, friends):
    assert (await create(client, friends[1])).status_code == 401


async def test_twenty_groups_an_hour(friends):
    sahil, asha, _ = friends
    codes = [(await create(sahil, asha)).status_code for _ in range(21)]
    assert codes == [201] * 20 + [429]


async def test_everyone_in_it_hears_about_it_live(friends, connect):
    sahil, asha, ravi = friends
    heard = {}
    for person, name in ((sahil, "sahil"), (asha, "asha"), (ravi, "ravi")):
        browser = await connect(person.cookies["access_token"])
        heard[name] = []
        browser.on("friends:changed", lambda *data, name=name: heard[name].append(data))
    await create(sahil, asha)
    # The next one reaches Ravi too, so by then the first would have arrived.
    await create(sahil, ravi)
    async with asyncio.timeout(3):
        while not heard["ravi"] or len(heard["sahil"]) < 2:
            await asyncio.sleep(0.01)
    assert (len(heard["asha"]), len(heard["ravi"])) == (1, 1)
    assert heard["asha"] == [()]
