from datetime import timedelta

from sqlalchemy import update

from app.models import FriendRequest


async def ask(browser, username):
    return await browser.post("/friend-requests", json={"username": username})


async def lists(browser):
    response = await browser.get("/friend-requests")
    assert response.status_code == 200
    return response.json()


async def accept(browser, request_id):
    return await browser.post(f"/friend-requests/{request_id}/accept")


async def chats(browser):
    response = await browser.get("/conversations")
    assert response.status_code == 200
    return response.json()


async def decline(browser, request_id):
    return await browser.post(f"/friend-requests/{request_id}/decline")


async def cancel(browser, request_id):
    return await browser.delete(f"/friend-requests/{request_id}")


async def decline_all(browser):
    for request in (await lists(browser))["received"]:
        assert (await decline(browser, request["id"])).status_code == 204


async def days_pass(session, days):
    """Moves every request, and when it was declined, into the past."""
    ago = timedelta(days=days)
    await session.execute(
        update(FriendRequest).values(
            created_at=FriendRequest.created_at - ago,
            declined_at=FriendRequest.declined_at - ago,
        )
    )
    await session.commit()


async def block(browser, user_id):
    return await browser.put(f"/blocks/{user_id}")


async def unblock(browser, user_id):
    return await browser.delete(f"/blocks/{user_id}")


async def make_friends(sender, receiver, receiver_name):
    """Gives the id of their chat."""
    request = (await ask(sender, receiver_name)).json()["id"]
    return (await accept(receiver, request)).json()["conversation_id"]
