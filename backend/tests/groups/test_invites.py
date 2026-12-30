"""Making, listing and cancelling the links that let people join a group."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError

from app.models import InviteKey, User
from app.services.invites import hash_token
from tests.friends.helpers import chats
from tests.groups.helpers import cancel, create, invite, invites


@pytest.fixture
async def group(friends):
    """Sahil is its admin, Asha a member. Ravi isn't in it."""
    sahil, asha, _ = friends
    return (await create(sahil, asha)).json()["conversation_id"]


async def how_many(session):
    return await session.scalar(select(func.count()).select_from(InviteKey))


@pytest.mark.parametrize("lasts, hours", [("1h", 1), ("1d", 24), ("7d", 168)])
async def test_making_a_link(session, friends, group, lasts, hours):
    response = await invite(friends[0], group, lasts, max_uses=3)
    assert response.status_code == 201
    made = response.json()
    assert (made["uses"], made["max_uses"]) == (0, 3)
    left = datetime.fromisoformat(made["expires_at"]) - datetime.now(UTC)
    assert abs(left - timedelta(hours=hours)) < timedelta(minutes=1)
    # Only the fingerprint is kept, and the secret part is never shown again.
    saved = await session.scalar(select(InviteKey))
    assert len(made["token"]) == 32
    assert saved.token_hash == hash_token(made["token"]) != made["token"]
    token = made.pop("token")
    listed = await friends[0].get(f"/groups/{group}/invites")
    assert listed.json() == [made]
    assert token not in listed.text


async def test_every_link_is_different(friends, group):
    tokens = {(await invite(friends[0], group)).json()["token"] for _ in range(5)}
    assert len(tokens) == 5


async def test_only_the_admin_can_do_anything(session, client, friends, group):
    sahil, asha, ravi = friends
    made = (await invite(sahil, group)).json()["id"]
    for browser, code in ((asha, 403), (ravi, 404), (client, 401)):
        for response in (
            await invite(browser, group),
            await browser.get(f"/groups/{group}/invites"),
            await cancel(browser, group, made),
        ):
            assert response.status_code == code
    assert await how_many(session) == 1


async def test_only_groups_have_links(friends):
    sahil = friends[0]
    private = next(chat for chat in await chats(sahil) if chat["type"] == "dm")
    for chat in (private["id"], uuid.uuid4()):
        assert (await invite(sahil, chat)).status_code == 404


async def test_cancelling(session, friends, group):
    sahil = friends[0]
    first, second = [(await invite(sahil, group)).json()["id"] for _ in range(2)]
    assert [one["id"] for one in await invites(sahil, group)] == [second, first]
    for _ in range(2):
        assert (await cancel(sahil, group, first)).status_code == 204
    assert [one["id"] for one in await invites(sahil, group)] == [second]


async def test_an_admin_cannot_cancel_links_of_another_group(friends, group):
    sahil, asha, _ = friends
    made = (await invite(sahil, group)).json()["id"]
    hers = (await create(asha, sahil)).json()["conversation_id"]
    assert (await cancel(asha, hers, made)).status_code == 204
    assert len(await invites(sahil, group)) == 1


@pytest.mark.parametrize(
    "lasts, max_uses", [("2h", 1), ("1d", 0), ("1d", 20), ("1d", -1)]
)
async def test_other_limits_are_refused(friends, group, lasts, max_uses):
    assert (await invite(friends[0], group, lasts, max_uses)).status_code == 422


@pytest.mark.parametrize("why", ["expired", "used up"])
async def test_links_that_stopped_working_disappear(session, friends, group, why):
    sahil = friends[0]
    await invite(sahil, group)
    values = (
        {"expires_at": func.now()} if why == "expired" else {"uses": InviteKey.max_uses}
    )
    await session.execute(update(InviteKey).values(values))
    await session.commit()
    assert await invites(sahil, group) == []
    # They are removed when the next one is made.
    await invite(sahil, group)
    assert await how_many(session) == 1


async def test_ten_links_at_a_time_also_at_the_same_moment(session, friends, group):
    sahil = friends[0]
    answers = await asyncio.gather(*(invite(sahil, group) for _ in range(12)))
    assert sorted(a.status_code for a in answers) == [201] * 10 + [409] * 2
    await cancel(sahil, group, (await invites(sahil, group))[0]["id"])
    assert (await invite(sahil, group)).status_code == 201


async def test_twenty_links_an_hour(friends, group):
    sahil = friends[0]
    for _ in range(20):
        made = await invite(sahil, group)
        await cancel(sahil, group, made.json()["id"])
    assert (await invite(sahil, group)).status_code == 429


async def test_the_database_refuses_one_use_too_many(session, friends, group):
    await invite(friends[0], group, max_uses=1)
    await session.execute(update(InviteKey).values(uses=1))
    with pytest.raises(IntegrityError, match="ck_invite_keys_uses"):
        await session.execute(update(InviteKey).values(uses=InviteKey.uses + 1))
    await session.rollback()


async def test_links_go_when_their_maker_deletes_their_account(session, friends, group):
    await invite(friends[0], group)
    await session.execute(delete(User).where(User.id == friends[0].user_id))
    await session.commit()
    assert await how_many(session) == 0
