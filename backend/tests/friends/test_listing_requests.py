from tests.friends.helpers import ask, decline_all, lists


async def test_you_must_be_logged_in(client, people):
    assert (await client.get("/friend-requests")).status_code == 401


async def test_without_requests_both_lists_are_empty(people):
    assert await lists(people[0]) == {"received": [], "sent": []}


async def test_each_side_sees_the_other_person(people):
    sahil, asha, ravi = people
    answer = (await ask(sahil, "asha")).json()

    assert await lists(sahil) == {"received": [], "sent": [answer]}
    # Exactly these details: no email, and nothing about declining.
    assert answer == {
        "id": answer["id"],
        "user_id": str(asha.user_id),
        "username": "Asha",
        "display_name": "Asha",
        "avatar_url": None,
        "created_at": answer["created_at"],
    }
    seen_by_asha = answer | {
        "user_id": str(sahil.user_id),
        "username": "sahil",
        "display_name": "sahil",
    }
    assert await lists(asha) == {"received": [seen_by_asha], "sent": []}
    # Nobody else sees it.
    assert await lists(ravi) == {"received": [], "sent": []}


async def test_newest_first(people):
    sahil, asha, ravi = people
    await ask(sahil, "asha")
    await ask(sahil, "ravi")
    await ask(asha, "ravi")
    assert [r["username"] for r in (await lists(sahil))["sent"]] == ["ravi", "Asha"]
    received = (await lists(ravi))["received"]
    assert [r["username"] for r in received] == ["Asha", "sahil"]


async def test_declining_hides_it_from_one_side_only(people):
    sahil, asha, _ = people
    await ask(sahil, "asha")
    before = await lists(sahil)
    await decline_all(asha)
    assert await lists(asha) == {"received": [], "sent": []}
    assert await lists(sahil) == before
