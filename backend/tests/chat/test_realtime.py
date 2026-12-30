import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
import socketio
from socketio.exceptions import ConnectionError
from sqlalchemy import delete

from app.core.config import get_settings
from app.core.redis import redis_client
from app.models import User
from app.services import realtime, refresh_tokens
from app.services.live_line import CHANNEL, OtherCopies, is_same_host, user_room
from app.services.realtime import sio
from app.services.security import read_access_token
from tests.helpers import log_in, make_token, register


async def reason_refused(connect, token):
    with pytest.raises(ConnectionError):
        await connect(token)
    return connect.reasons[-1]["message"]


async def test_logged_in_people_connect_as_themselves(client, connect):
    for name in ("sahil", "asha"):
        account = await register(client, name)
        await log_in(client, name)
        browser = await connect(client.cookies["access_token"])
        details = await sio.get_session(browser.get_sid())
        assert details["user_id"] == uuid.UUID(account["id"])


@pytest.mark.parametrize(
    "token",
    [None, "", "nonsense", make_token(secret="x" * 40), make_token(exp=1), make_token()],
    ids=["none", "empty", "nonsense", "forged", "expired", "unknown user"],
)
async def test_everyone_else_is_refused(connect, token):
    assert await reason_refused(connect, token) == "Please log in."


async def test_deleted_accounts_are_refused(client, connect, session):
    await register(client, "sahil")
    await log_in(client, "sahil")
    token = client.cookies["access_token"]
    await connect(token)
    await session.execute(delete(User))
    await session.commit()
    assert await reason_refused(connect, token) == "Please log in."


async def test_other_websites_are_refused(client, connect, server):
    await register(client, "sahil")
    await log_in(client, "sahil")
    token = client.cookies["access_token"]
    await connect(token, Origin=server)
    with pytest.raises(ConnectionError):
        await connect(token, Origin="https://evil.example")


@pytest.mark.parametrize(
    "origin, allowed",
    [
        ("http://192.168.1.3:3000", True),
        ("https://192.168.1.3:3000", True),
        ("https://192.168.1.3:4000", False),
        ("https://evil.example", False),
        ("https://192.168.1.3:3000.evil.example", False),
        ("https://192.168.1.3:3000@evil.example", False),
        ("null", False),
        (None, False),
    ],
)
def test_which_pages_may_connect_while_developing(origin, allowed):
    behind_the_website = {
        "HTTP_HOST": "127.0.0.1:8000",
        "HTTP_X_FORWARDED_HOST": "192.168.1.3:3000",
    }
    assert is_same_host(origin, behind_the_website) is allowed


async def test_the_fallback_without_websockets_needs_a_login_too(client):
    """Some networks block WebSockets, so browsers can also use ordinary requests."""

    async def open_connection():
        url = "/socket.io/?EIO=4&transport=polling"
        opened = await client.get(url)
        assert opened.status_code == 200
        url += f"&sid={json.loads(opened.text[1:])['sid']}"
        assert (await client.post(url, content="40")).status_code == 200
        return (await client.get(url)).text

    refused = await open_connection()
    assert refused.startswith("44") and "Please log in" in refused
    await register(client, "sahil")
    await log_in(client, "sahil")
    accepted = await open_connection()
    assert accepted.startswith('40{"sid"')
    await sio.disconnect(json.loads(accepted[2:])["sid"])


async def hung_up(browser):
    try:
        async with asyncio.timeout(2):
            while browser.connected:
                await asyncio.sleep(0.01)
    except TimeoutError:
        return False
    return True


async def two_devices(client, connect):
    """The same person on a phone and a laptop: (connection, cookies) for each."""
    await register(client, "sahil")
    devices = []
    for _ in range(2):
        client.cookies.clear()
        await log_in(client, "sahil")
        cookies = dict(client.cookies)
        devices.append((await connect(cookies["access_token"]), cookies))
    client.cookies.clear()
    return devices


async def post(client, path, cookies):
    client.cookies.clear()
    header = "; ".join(f"{name}={value}" for name, value in cookies.items())
    response = await client.post(path, headers={"cookie": header})
    client.cookies.clear()
    return response


async def test_logging_out_hangs_up_that_device_only(client, connect):
    (phone, phone_cookies), (laptop, _) = await two_devices(client, connect)
    second_tab = await connect(phone_cookies["access_token"])

    response = await post(client, "/auth/logout", phone_cookies)

    assert response.status_code == 204
    assert await hung_up(phone) and await hung_up(second_tab)
    assert laptop.connected
    # A copy of the pass made before logging out can't open a new connection.
    reason = await reason_refused(connect, phone_cookies["access_token"])
    assert reason == "Please log in."


async def test_logging_out_after_a_renewal_still_hangs_up(client, connect):
    (phone, cookies), _ = await two_devices(client, connect)
    renewed = dict((await post(client, "/auth/refresh", cookies)).cookies)
    assert phone.connected  # renewing doesn't interrupt anything

    await post(client, "/auth/logout", renewed)

    assert await hung_up(phone)


async def test_a_stolen_renewal_token_hangs_up_that_login(
    client, connect, monkeypatch
):
    monkeypatch.setattr(refresh_tokens, "REUSE_GRACE", timedelta(0))
    (phone, cookies), (laptop, _) = await two_devices(client, connect)
    assert (await post(client, "/auth/refresh", cookies)).status_code == 200

    assert (await post(client, "/auth/refresh", cookies)).status_code == 401

    assert await hung_up(phone)
    assert laptop.connected


async def test_the_connection_ends_when_the_pass_runs_out(client, connect):
    (phone, cookies), (laptop, _) = await two_devices(client, connect)
    access = read_access_token(cookies["access_token"])
    short = make_token(
        sub=str(access.user_id),
        login=str(access.login_id),
        exp=datetime.now(UTC) + timedelta(seconds=2),
    )
    browser = await connect(short)

    assert await hung_up(browser)
    assert phone.connected and laptop.connected


async def test_logging_out_while_connecting_leaves_nothing_open(
    client, connect, monkeypatch
):
    await register(client, "sahil")
    await log_in(client, "sahil")
    cookies = dict(client.cookies)
    checked = asyncio.Event()
    real_check = refresh_tokens.is_active

    async def slow_check(*args):
        # The worst moment: the check has passed, but the connection isn't ready yet.
        active = await real_check(*args)
        checked.set()
        await asyncio.sleep(0.3)
        return active

    monkeypatch.setattr(refresh_tokens, "is_active", slow_check)
    opening = asyncio.create_task(connect(cookies["access_token"]))
    await checked.wait()
    response = await post(client, "/auth/logout", cookies)

    assert response.status_code == 204
    await opening
    # Ask the server. The test's own client ignores being disconnected if that happens
    # in the moment before it sees itself as connected.
    room = realtime.login_room(read_access_token(cookies["access_token"]).login_id)
    assert not list(sio.manager.get_participants("/", room))


async def test_a_failed_connection_does_not_block_logging_out(
    client, connect, monkeypatch
):
    (phone, cookies), _ = await two_devices(client, connect)

    async def broken(*args):
        raise RuntimeError("database is down")

    with monkeypatch.context() as patch:
        patch.setattr(refresh_tokens, "is_active", broken)
        with pytest.raises(ConnectionError):
            await connect(cookies["access_token"])

    async with asyncio.timeout(3):
        response = await post(client, "/auth/logout", cookies)
    assert response.status_code == 204
    assert await hung_up(phone)


async def test_a_stuck_connection_does_not_block_logging_out(
    client, connect, monkeypatch
):
    (phone, cookies), _ = await two_devices(client, connect)
    checking, release = asyncio.Event(), asyncio.Event()

    async def stuck(*args):
        checking.set()
        await release.wait()
        return True

    monkeypatch.setattr(realtime, "SETUP_LIMIT", 0.2)
    monkeypatch.setattr(refresh_tokens, "is_active", stuck)
    opening = asyncio.create_task(connect(cookies["access_token"]))
    await checking.wait()
    async with asyncio.timeout(3):
        await post(client, "/auth/logout", cookies)
    assert await hung_up(phone)

    # Even when the check finishes late, that connection must not come alive.
    release.set()
    with pytest.raises(ConnectionError):
        await opening


async def listening_to_other_copies():
    async with asyncio.timeout(3):
        while not dict(await redis_client.pubsub_numsub(CHANNEL)).get(CHANNEL):
            await asyncio.sleep(0.01)


async def log_out_on_another_copy(cookies):
    """Only the announcement that another copy would make."""
    login_id = read_access_token(cookies["access_token"]).login_id
    other_copy = OtherCopies(
        str(get_settings().redis_url), channel=CHANNEL, write_only=True
    )
    await other_copy.tell_to_hang_up(realtime.login_room(login_id))
    await other_copy.redis.aclose()


async def test_logging_out_on_another_copy_hangs_up_that_device_only(client, connect):
    (phone, cookies), (laptop, _) = await two_devices(client, connect)
    second_tab = await connect(cookies["access_token"])
    await listening_to_other_copies()

    await log_out_on_another_copy(cookies)

    assert await hung_up(phone) and await hung_up(second_tab)
    assert laptop.connected


async def test_logging_out_on_another_copy_while_connecting_leaves_nothing_open(
    client, connect, monkeypatch
):
    (_, cookies), _ = await two_devices(client, connect)
    await listening_to_other_copies()
    checked, finish = asyncio.Event(), asyncio.Event()

    async def slow_check(*args):
        checked.set()
        await finish.wait()
        return True

    monkeypatch.setattr(refresh_tokens, "is_active", slow_check)
    opening = asyncio.create_task(connect(cookies["access_token"]))
    await checked.wait()
    await log_out_on_another_copy(cookies)
    # Heard while the connection is still being set up.
    async with asyncio.timeout(3):
        while not realtime.other_copies._hanging_up:
            await asyncio.sleep(0.01)
    finish.set()

    await opening
    room = realtime.login_room(read_access_token(cookies["access_token"]).login_id)
    async with asyncio.timeout(3):
        while list(sio.manager.get_participants("/", room)):
            await asyncio.sleep(0.01)


async def test_logging_out_tells_the_other_copies(client, connect):
    (_, cookies), _ = await two_devices(client, connect)
    room = realtime.login_room(read_access_token(cookies["access_token"]).login_id)
    async with redis_client.pubsub(ignore_subscribe_messages=True) as another_copy:
        await another_copy.subscribe(CHANNEL)
        await post(client, "/auth/logout", cookies)
        async with asyncio.timeout(3):
            async for message in another_copy.listen():
                heard = json.loads(message["data"])
                if heard["method"] == "close_room":
                    break
    assert heard["room"] == room


async def test_events_from_another_copy_of_the_server_arrive(client, connect):
    account = await register(client, "sahil")
    await log_in(client, "sahil")
    browser = await connect(client.cookies["access_token"])
    seen = []
    browser.on("typing", seen.append)
    await listening_to_other_copies()

    # Can only send, and knows nobody who is connected here.
    other_copy = socketio.AsyncRedisManager(
        str(get_settings().redis_url), channel=CHANNEL, write_only=True
    )
    await other_copy.emit("typing", "hello", to=user_room(uuid.UUID(account["id"])))
    await other_copy.redis.aclose()

    async with asyncio.timeout(3):
        while not seen:
            await asyncio.sleep(0.01)
    # Once, not twice.
    await asyncio.sleep(0.2)
    assert seen == ["hello"]
