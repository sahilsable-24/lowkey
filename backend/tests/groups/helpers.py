import uuid

# The right shape, but not real. Only browsers can tell.
SEAL = {"sign_public": "B" + "i" * 86, "signature": "j" * 86}
JOINING = {"nonce": "n" * 16, "signature": "k" * 86}

async def create(browser, *members, name="Roommates"):
    """Members are people from the tests, or plain ids."""
    ids = [str(getattr(one, "user_id", one)) for one in members]
    return await browser.post("/groups", json={"name": name, "member_ids": ids})


async def invite(browser, group, lasts="1d", max_uses=5):
    body = {"lasts": lasts, "max_uses": max_uses} | SEAL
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
    return await browser.post("/invites/join", json={"token": token} | JOINING)


async def leave(browser, group):
    return await remove(browser, group, browser)


async def remove(browser, group, member):
    return await browser.delete(f"/groups/{group}/members/{member.user_id}")


async def add_key(browser, group, number, *members):
    copies = [
        {
            "user_id": str(member.user_id),
            "ephemeral_public": "B" + "e" * 86,
            "locked_key": "k" * 80,
            "signature": "s" * 86,
        }
        for member in members
    ]
    body = {"key_number": number, "copies": copies}
    return await browser.post(f"/conversations/{group}/keys", json=body)


async def send(browser, group, number):
    body = {
        "client_id": str(uuid.uuid4()),
        "key_number": number,
        "nonce": "n" * 16,
        "ciphertext": "c" * 40,
        "signature": "s" * 86,
    }
    return await browser.post(f"/conversations/{group}/messages", json=body)
