import asyncio

import pytest
from sqlalchemy import select

from app.models import Conversation, FriendRequest
from app.services.members import dm_key
from tests.friends.helpers import ask, decline_all


async def saved(session):
    """(from, to, declined) for every request."""
    rows = await session.execute(
        select(
            FriendRequest.from_user_id,
            FriendRequest.to_user_id,
            FriendRequest.declined_at.is_not(None),
        )
    )
    return [tuple(row) for row in rows]


async def test_a_request_is_saved_and_capitals_do_not_matter(session, people):
    sahil, asha, _ = people
    response = await ask(sahil, " aSHA ")
    assert response.status_code == 200
    assert response.json()["username"] == "Asha"
    assert await saved(session) == [(sahil.user_id, asha.user_id, False)]


async def test_you_must_be_logged_in(session, client, people):
    assert (await ask(client, "Asha")).status_code == 401
    assert await saved(session) == []


@pytest.mark.parametrize(
    ("username", "code", "message"),
    [
        ("nobody_here", 404, "Nobody has that username."),
        ("SAHIL", 400, "That's your own username."),
    ],
)
async def test_unknown_and_own_names_are_explained(
    session, people, username, code, message
):
    response = await ask(people[0], username)
    assert (response.status_code, response.json()["detail"]) == (code, message)
    assert await saved(session) == []


@pytest.mark.parametrize("username", ["", "ab", "x" * 33, "a b c", "asha\x00", None])
async def test_impossible_names_are_refused(people, username):
    assert (await ask(people[0], username)).status_code == 422


async def test_people_who_already_chat_need_no_request(session, people):
    sahil, asha, _ = people
    session.add(Conversation(type="dm", dm_key=dm_key(asha.user_id, sahil.user_id)))
    await session.commit()
    response = await ask(sahil, "asha")
    assert response.status_code == 409
    assert response.json()["detail"] == "You already have a chat with Asha."
    assert await saved(session) == []


async def test_if_they_asked_first_you_answer_theirs(session, people):
    sahil, asha, _ = people
    await ask(asha, "sahil")
    response = await ask(sahil, "asha")
    assert response.status_code == 409
    assert "already asked you" in response.json()["detail"]
    assert await saved(session) == [(asha.user_id, sahil.user_id, False)]


async def test_the_sender_cannot_tell_they_were_declined(session, people):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    waiting = await ask(sahil, "asha")
    await decline_all(asha)
    declined = await ask(sahil, "asha")

    assert declined.status_code == waiting.status_code == 200
    assert declined.json() == waiting.json()
    # And asking again doesn't bring it back.
    assert await saved(session) == [(sahil.user_id, asha.user_id, True)]


async def test_you_can_add_someone_you_declined(session, people):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await decline_all(asha)
    assert (await ask(asha, "sahil")).status_code == 200
    assert await saved(session) == [(asha.user_id, sahil.user_id, False)]


async def test_pressing_add_at_the_same_moment_leaves_one_request(session, people):
    sahil, asha, _ = people
    results = await asyncio.gather(
        *(ask(sahil, "asha") for _ in range(4)), *(ask(asha, "sahil") for _ in range(4))
    )
    # Whoever was first is waiting; the other is told to answer.
    assert sorted(r.status_code for r in results) == [200] * 4 + [409] * 4
    assert len(await saved(session)) == 1


async def test_twenty_tries_an_hour_each(session, people):
    sahil, asha, _ = people
    codes = [(await ask(sahil, f"guess_{i}")).status_code for i in range(20)]
    assert codes == [404] * 20
    blocked = await ask(sahil, "asha")
    assert blocked.status_code == 429
    assert 0 < int(blocked.headers["retry-after"]) <= 60 * 60
    assert await saved(session) == []
    # Only for that person.
    assert (await ask(asha, "ravi")).status_code == 200
