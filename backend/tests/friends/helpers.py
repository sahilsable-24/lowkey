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
