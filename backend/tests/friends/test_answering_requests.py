import asyncio
import uuid

import pytest

from tests.friends.helpers import (
    accept,
    ask,
    cancel,
    days_pass,
    decline,
    decline_all,
    lists,
)

NOTHING = {"received": [], "sent": []}


async def test_cancelling_removes_it_and_allows_asking_again(people):
    sahil, asha, _ = people
    first = (await ask(sahil, "asha")).json()
    assert (await cancel(sahil, first["id"])).status_code == 204
    assert await lists(sahil) == await lists(asha) == NOTHING

    await ask(sahil, "asha")
    assert len((await lists(asha))["received"]) == 1


async def test_after_a_cancel_the_other_person_can_ask(people):
    sahil, asha, _ = people
    await cancel(sahil, (await ask(sahil, "asha")).json()["id"])
    assert (await ask(asha, "sahil")).status_code == 200


@pytest.mark.parametrize("declined", [False, True], ids=["waiting", "declined"])
async def test_the_sender_sees_the_same_whether_declined_or_not(people, declined):
    """Everything the sender can do, compared with a request that is still waiting."""
    sahil, asha, _ = people
    first = (await ask(sahil, "asha")).json()
    if declined:
        await decline_all(asha)

    cancelled = await cancel(sahil, first["id"])
    assert (cancelled.status_code, cancelled.content) == (204, b"")
    assert await lists(sahil) == NOTHING
    assert (await cancel(sahil, first["id"])).status_code == 404

    again = await ask(sahil, "asha")
    assert again.status_code == 200
    again = again.json()
    assert again["id"] != first["id"]
    assert again["created_at"] > first["created_at"]
    changed = {"id": again["id"], "created_at": again["created_at"]}
    assert again == first | changed
    assert await lists(sahil) == {"received": [], "sent": [again]}
    assert (await ask(sahil, "asha")).json() == again

    # The one difference is on the other side.
    assert len((await lists(asha))["received"]) == (0 if declined else 1)


async def test_cancelling_over_and_over_never_reaches_someone_who_declined(people):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await decline_all(asha)
    for _ in range(3):
        [request] = (await lists(sahil))["sent"]
        assert (await cancel(sahil, request["id"])).status_code == 204
        await ask(sahil, "asha")
        assert await lists(asha) == NOTHING


async def test_you_can_still_add_someone_who_cancelled_after_you_declined(people):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()
    await decline_all(asha)
    await cancel(sahil, request["id"])
    assert (await ask(asha, "sahil")).status_code == 200
    assert len((await lists(sahil))["received"]) == 1


async def test_declining_twice_is_fine(people):
    sahil, asha, _ = people
    request = (await ask(sahil, "asha")).json()
    codes = [(await decline(asha, request["id"])).status_code for _ in range(2)]
    assert codes == [204, 204]


async def test_only_the_right_person_can_answer(client, people):
    sahil, asha, ravi = people
    request = (await ask(sahil, "asha")).json()["id"]
    for attempt in (
        accept(sahil, request),  # the sender can't accept or decline
        decline(sahil, request),
        cancel(asha, request),  # the receiver can't cancel
        accept(ravi, request),
        decline(ravi, request),
        cancel(ravi, request),
        accept(asha, uuid.uuid4()),
        decline(asha, uuid.uuid4()),
        cancel(sahil, uuid.uuid4()),
    ):
        response = await attempt
        assert response.status_code == 404
        assert response.json()["detail"] == "That request is no longer there."
    assert (await accept(client, request)).status_code == 401
    assert (await decline(client, request)).status_code == 401
    assert (await cancel(client, request)).status_code == 401
    assert len((await lists(asha))["received"]) == 1


async def test_declining_and_cancelling_at_the_same_moment(people):
    sahil, asha, _ = people
    for _ in range(5):
        request = (await ask(sahil, "asha")).json()["id"]
        declined, cancelled = await asyncio.gather(
            decline(asha, request), cancel(sahil, request)
        )
        assert cancelled.status_code == 204
        assert declined.status_code in (204, 404)
        assert await lists(sahil) == await lists(asha) == NOTHING


@pytest.mark.parametrize("cancels_first", [False, True])
async def test_a_decline_lasts_seven_days(session, people, cancels_first):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await decline_all(asha)

    async def ask_again():
        if cancels_first:
            [request] = (await lists(sahil))["sent"]
            assert (await cancel(sahil, request["id"])).status_code == 204
        before = (await lists(sahil))["sent"]
        answer = await ask(sahil, "asha")
        assert answer.status_code == 200
        if not cancels_first:
            # Coming back looks exactly like having waited all along.
            assert [answer.json()] == before
        assert (await lists(sahil))["sent"] == [answer.json()]
        return len((await lists(asha))["received"])

    await days_pass(session, 6)
    assert await ask_again() == 0
    # Asking in the meantime doesn't start the seven days again.
    await days_pass(session, 1)
    assert await ask_again() == 1

    # And it can be answered, or declined for another seven days.
    await decline_all(asha)
    assert await ask_again() == 0


async def test_a_declined_request_does_not_come_back_by_itself(session, people):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    await decline_all(asha)
    await days_pass(session, 30)
    assert (await lists(asha))["received"] == []
