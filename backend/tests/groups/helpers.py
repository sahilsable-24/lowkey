async def create(browser, *members, name="Roommates"):
    """Members are people from the tests, or plain ids."""
    ids = [str(getattr(one, "user_id", one)) for one in members]
    return await browser.post("/groups", json={"name": name, "member_ids": ids})


async def invite(browser, group, lasts="1d", max_uses=5):
    body = {"lasts": lasts, "max_uses": max_uses}
    return await browser.post(f"/groups/{group}/invites", json=body)


async def invites(browser, group):
    response = await browser.get(f"/groups/{group}/invites")
    assert response.status_code == 200
    return response.json()


async def cancel(browser, group, invite_id):
    return await browser.delete(f"/groups/{group}/invites/{invite_id}")


async def look(browser, token):
    return await browser.post("/invites/look", json={"token": token})


async def join(browser, token):
    return await browser.post("/invites/join", json={"token": token})
