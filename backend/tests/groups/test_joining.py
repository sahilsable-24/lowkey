"""Looking at an invite link, and joining a group with it."""

import asyncio
import uuid

import httpx
import pytest
from sqlalchemy import delete, func, insert, select, update

from app.main import app
from app.models import Conversation, ConversationMember, InviteKey, Message, User
from tests.friends.helpers import block, chats
from tests.groups.helpers import (
    JOINING,
    SEAL,
    cancel,
    create,
    invite,
    invites,
    join,
    leave,
    look,
)
from tests.helpers import log_in, register

DEAD = (404, "This invite link doesn't work any more.")


@pytest.fixture
async def group(friends):
    """Sahil is its admin, Asha a member. Ravi isn't in it."""
    sahil, asha, _ = friends
    return (await create(sahil, asha)).json()["conversation_id"]


@pytest.fixture
async def token(friends, group):
    return (await invite(friends[0], group, max_uses=5)).json()["token"]


@pytest.fixture
async def more_people(client):
    """Four more logged-in people."""
    browsers = []
    for name in ("one", "two", "three", "four"):
        browser = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        )
        browser.user_id = uuid.UUID((await register(browser, f"user_{name}"))["id"])
        await log_in(browser, f"user_{name}")
        browsers.append(browser)
    yield browsers
    for browser in browsers:
        await browser.aclose()


def said(response):
    return response.status_code, response.json().get("detail")


async def names(browser, group):
    """Everyone in the group, as this person sees it. None if they aren't in it."""
    for chat in await chats(browser):
        if chat["id"] == group:
            return {member["username"] for member in chat["members"]}


async def uses(session):
    return await session.scalar(select(InviteKey.uses))


async def test_looking_changes_nothing(session, friends, group, token):
    ravi = friends[2]
    response = await look(ravi, token)
    assert response.status_code == 200
    assert response.json() == {
        "group_name": "Roommates",
        "member_count": 2,
        "group_id": group,
        "sign_public": SEAL["sign_public"],
        "conversation_id": None,
    }
    assert await uses(session) == 0
    assert await names(ravi, group) is None


async def test_joining(session, friends, group, token):
    sahil, _, ravi = friends
    response = await join(ravi, token)
    assert (response.status_code, response.json()) == (200, {"conversation_id": group})
    for person in friends:
        assert await names(person, group) == {"sahil", "Asha", "ravi"}
    role = select(ConversationMember.role).where(
        ConversationMember.conversation_id == uuid.UUID(group),
        ConversationMember.user_id == ravi.user_id,
    )
    assert await session.scalar(role) == "member"
    assert (await invites(sahil, group))[0]["uses"] == 1


async def test_joining_twice_uses_the_link_once(session, friends, group):
    sahil, asha, ravi = friends
    token = (await invite(sahil, group, max_uses=1)).json()["token"]
    # Someone who is in it already doesn't use it up.
    assert (await join(asha, token)).status_code == 200
    assert await uses(session) == 0
    answers = await asyncio.gather(*(join(ravi, token) for _ in range(5)))
    assert [a.status_code for a in answers] == [200] * 5
    assert await uses(session) == 1
    # Used up now, but it still opens the group for him.
    assert (await look(ravi, token)).json()["conversation_id"] == group


@pytest.mark.parametrize("why", ["expired", "used up", "cancelled", "wrong"])
async def test_links_that_do_not_work(session, friends, group, token, why):
    sahil, _, ravi = friends
    if why == "cancelled":
        await cancel(sahil, group, (await invites(sahil, group))[0]["id"])
    elif why == "wrong":
        token = token[:-1] + ("a" if token[-1] != "a" else "b")
    else:
        values = {"expires_at": func.now()} if why == "expired" else {"uses": 5}
        await session.execute(update(InviteKey).values(values))
        await session.commit()
    assert said(await look(ravi, token)) == DEAD
    assert said(await join(ravi, token)) == DEAD
    assert await names(ravi, group) is None


async def test_only_one_gets_the_last_use(session, friends, group, more_people):
    token = (await invite(friends[0], group, max_uses=1)).json()["token"]
    answers = await asyncio.gather(*(join(one, token) for one in more_people))
    assert sorted(a.status_code for a in answers) == [200, 404, 404, 404]
    assert await uses(session) == 1
    assert len(await names(friends[0], group)) == 3


async def test_only_one_gets_the_last_place(session, friends, group, more_people):
    sahil = friends[0]
    # Two different links, so only the size of the group can stop them.
    tokens = [(await invite(sahil, group)).json()["token"] for _ in range(2)]
    extra = [
        {"username": f"filler{n}", "email": f"filler{n}@example.com"} for n in range(17)
    ]
    shared = {
        column.name: getattr(await session.get(User, sahil.user_id), column.key)
        for column in User.__table__.columns
        if not column.nullable and column.server_default is None
    }
    ids = await session.scalars(
        insert(User).returning(User.id), [shared | one for one in extra]
    )
    await session.execute(
        insert(ConversationMember),
        [{"conversation_id": uuid.UUID(group), "user_id": one} for one in ids.all()],
    )
    await session.commit()
    answers = await asyncio.gather(
        *(join(one, tokens[n % 2]) for n, one in enumerate(more_people))
    )
    assert sorted(a.status_code for a in answers) == [200, 409, 409, 409]
    count = select(func.count()).where(
        ConversationMember.conversation_id == uuid.UUID(group)
    )
    assert await session.scalar(count) == 20
    # Those who were refused didn't use up a link.
    assert await session.scalar(select(func.sum(InviteKey.uses))) == 1


async def test_blocked_by_the_maker_looks_like_a_dead_link(friends, group, token):
    sahil, _, ravi = friends
    await block(sahil, ravi.user_id)
    assert said(await look(ravi, token)) == DEAD
    assert said(await join(ravi, token)) == DEAD


async def test_blocks_of_others_do_not_matter(friends, group, token):
    _, asha, ravi = friends
    await block(asha, ravi.user_id)
    assert (await join(ravi, token)).status_code == 200


async def test_older_messages_count_as_read(session, friends, group, token):
    sahil, _, ravi = friends
    message = await session.scalar(
        insert(Message)
        .values(
            conversation_id=uuid.UUID(group),
            sender_id=sahil.user_id,
            client_id=uuid.uuid4(),
            key_number=1,
            nonce="n" * 16,
            ciphertext="c" * 30,
            signature="s" * 86,
        )
        .returning(Message.id)
    )
    await session.commit()
    await join(ravi, token)
    place = select(ConversationMember.last_read_message_id).where(
        ConversationMember.conversation_id == uuid.UUID(group),
        ConversationMember.user_id == ravi.user_id,
    )
    assert await session.scalar(place) == message


async def test_you_must_be_logged_in(client, token):
    assert (await look(client, token)).status_code == 401
    assert (await join(client, token)).status_code == 401


async def test_sixty_tries_an_hour(friends, token):
    ravi = friends[2]
    codes = [(await look(ravi, token)).status_code for _ in range(60)]
    assert codes == [200] * 60
    assert (await join(ravi, token)).status_code == 429


async def test_the_link_is_dead_when_the_group_is_gone(session, friends, group, token):
    await session.execute(
        delete(Conversation).where(Conversation.id == uuid.UUID(group))
    )
    await session.commit()
    assert said(await join(friends[2], token)) == DEAD


async def test_everyone_in_it_hears_about_it_live(friends, group, token, connect):
    heard = []
    for person in friends:
        browser = await connect(person.cookies["access_token"])
        browser.on("friends:changed", lambda *_, who=person.user_id: heard.append(who))
    await join(friends[2], token)
    async with asyncio.timeout(3):
        while len(heard) < 3:
            await asyncio.sleep(0.01)
    assert set(heard) == {person.user_id for person in friends}


async def test_the_signed_invitation_is_passed_on(friends, group, token):
    sahil, asha, ravi = friends
    await join(ravi, token)
    [chat] = [chat for chat in await chats(asha) if chat["id"] == group]
    proofs = {member["username"]: member["proof"] for member in chat["members"]}
    proof = {
        "invited_by": str(sahil.user_id),
        "invite_public": SEAL["sign_public"],
        "invite_signature": SEAL["signature"],
    } | JOINING
    assert proofs == {"sahil": None, "Asha": None, "ravi": proof}
    # Also after leaving, because of those they may have invited.
    await leave(ravi, group)
    [chat] = [chat for chat in await chats(asha) if chat["id"] == group]
    assert chat["former_members"][0]["proof"] == proof


async def test_links_without_a_seal_do_not_work(session, friends, token):
    await session.execute(update(InviteKey).values(sign_public=None, signature=None))
    await session.commit()
    assert said(await look(friends[2], token)) == DEAD
    assert said(await join(friends[2], token)) == DEAD
