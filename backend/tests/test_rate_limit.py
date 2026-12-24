import asyncio
import time
from contextlib import asynccontextmanager

import httpx
import pytest
from redis.asyncio import Redis
from redis.asyncio.retry import Retry
from redis.backoff import NoBackoff
from starlette.requests import Request

from app import rate_limit
from app.main import app
from app.redis import redis_client

PASSWORD = "correct horse battery"


@asynccontextmanager
async def visitor(address):
    transport = httpx.ASGITransport(app=app, client=(address, 1234))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def register(client, username="sahil"):
    return await client.post(
        "/auth/register",
        json={
            "username": username,
            "email": f"{username}@example.com",
            "display_name": username,
            "password": PASSWORD,
        },
    )


async def log_in(client, password=PASSWORD, identifier="sahil"):
    response = await client.post(
        "/auth/login", json={"identifier": identifier, "password": password}
    )
    return response


async def test_sixth_guess_is_blocked_even_with_the_right_password(client):
    await register(client)
    codes = [(await log_in(client, "wrong")).status_code for _ in range(5)]
    assert codes == [401] * 5

    response = await log_in(client)

    assert response.status_code == 429
    assert "set-cookie" not in response.headers
    assert 0 < int(response.headers["retry-after"]) <= 15 * 60
    # Changing capitals doesn't give extra guesses.
    assert (await log_in(client, identifier="SAHIL")).status_code == 429


async def test_strangers_guesses_do_not_lock_out_the_owner(client):
    await register(client)
    async with visitor("203.0.113.9") as stranger:
        for _ in range(6):
            response = await log_in(stranger, "wrong")
        assert response.status_code == 429

    assert (await log_in(client)).status_code == 200


async def test_block_ends_when_the_window_passes(client):
    await register(client)
    for _ in range(6):
        await log_in(client, "wrong")
    for key in await redis_client.keys("rl:login-*"):
        await redis_client.pexpire(key, 1)
    await asyncio.sleep(0.05)

    assert (await log_in(client)).status_code == 200


async def test_correct_logins_never_count(client):
    await register(client)
    for _ in range(4):
        await log_in(client, "wrong")
    for _ in range(22):
        assert (await log_in(client)).status_code == 200
    # The success cleared the earlier mistakes, so five more are allowed.
    codes = [(await log_in(client, "wrong")).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]


async def test_one_address_cannot_try_many_accounts(client):
    codes = [
        (await log_in(client, "wrong", f"user{i}")).status_code for i in range(21)
    ]
    assert codes == [401] * 20 + [429]


async def test_a_burst_of_parallel_guesses_is_limited(client):
    await register(client)
    responses = await asyncio.gather(*[log_in(client, "wrong") for _ in range(12)])
    assert sorted(r.status_code for r in responses) == [401] * 5 + [429] * 7


async def test_signups_are_limited_per_address(client):
    codes = [(await register(client, f"user{i}")).status_code for i in range(11)]
    assert codes == [201] * 10 + [429]
    async with visitor("203.0.113.9") as other:
        assert (await register(other, "someone")).status_code == 201


async def test_every_counter_expires_and_hides_who_it_is_about(client):
    await register(client)
    await log_in(client, "wrong")
    await log_in(client)
    keys = await redis_client.keys("*")
    assert keys
    for key in keys:
        assert await redis_client.ttl(key) > 0
        assert "sahil" not in key and "127.0.0.1" not in key


async def test_login_still_works_when_redis_is_down(client, monkeypatch):
    await register(client)
    broken = Redis(
        host="127.0.0.1",
        port=1,
        socket_connect_timeout=0.5,
        socket_timeout=0.5,
        retry=Retry(NoBackoff(), 0),
    )
    monkeypatch.setattr(rate_limit, "redis_client", broken)

    started = time.perf_counter()
    assert (await log_in(client)).status_code == 200
    assert (await log_in(client, "wrong")).status_code == 401
    assert time.perf_counter() - started < 6


@pytest.mark.parametrize(
    ("host", "expected"),
    [
        ("203.0.113.9", "203.0.113.9"),
        ("::ffff:203.0.113.9", "203.0.113.9"),
        ("2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"),
        ("2001:db8:1:2:bbbb::2", "2001:db8:1:2::/64"),
    ],
)
def test_client_address(host, expected):
    request = Request({"type": "http", "client": (host, 1)})
    assert rate_limit.client_address(request) == expected
