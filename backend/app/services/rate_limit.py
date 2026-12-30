"""Limits on repeated attempts, counted in Redis.

If Redis is unavailable the limits are skipped, so an outage doesn't lock everyone out.
"""

import hashlib
import ipaddress
import logging
from dataclasses import dataclass

from fastapi import HTTPException, Request, status
from redis.exceptions import RedisError

from app.core.redis import redis_client

logger = logging.getLogger("lowkey")


@dataclass(frozen=True)
class Limit:
    name: str
    attempts: int
    seconds: int

    def key(self, *parts: str) -> str:
        # Hashed, so emails and addresses aren't readable in Redis.
        who = hashlib.sha256("\n".join(parts).encode()).hexdigest()
        return f"rl:{self.name}:{who}"


LOGIN_ACCOUNT = Limit("login-account", 5, 15 * 60)
# Ignores the address, so it still holds if someone fakes or changes theirs. Set high,
# because a stranger can use it up and briefly lock the owner out of logging in.
LOGIN_ACCOUNT_TOTAL = Limit("login-account-total", 50, 60 * 60)
LOGIN_ADDRESS = Limit("login-address", 20, 15 * 60)
LOGIN_PARAMETERS_ADDRESS = Limit("login-parameters-address", 60, 15 * 60)
REGISTER_ADDRESS = Limit("register-address", 10, 60 * 60)
FRIEND_REQUEST = Limit("friend-request", 20, 60 * 60)
CREATE_GROUP = Limit("create-group", 20, 60 * 60)
CREATE_INVITE = Limit("create-invite", 20, 60 * 60)
# Browsers replace a key they can't open. This stops one that keeps making bad ones.
NEW_CHAT_KEY = Limit("new-chat-key", 60, 60 * 60)
USE_INVITE = Limit("use-invite", 60, 60 * 60)


def client_address(request: Request) -> str:
    """The caller's address. IPv6 is grouped by /64, which is one household."""
    host = request.client.host if request.client else "unknown"
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return host
    if address.version == 4:
        return host
    if address.ipv4_mapped:
        return str(address.ipv4_mapped)
    return str(ipaddress.ip_network((int(address), 64), strict=False))


async def hit(limit: Limit, *parts: str) -> None:
    """Count an attempt, and refuse it with a 429 if there have been too many.

    Counting comes before the work, so a burst of parallel guesses can't slip through.
    """
    key = limit.key(*parts)
    try:
        async with redis_client.pipeline(transaction=True) as pipe:
            pipe.incr(key)
            pipe.expire(key, limit.seconds, nx=True)
            pipe.ttl(key)
            count, _, wait = await pipe.execute()
    except RedisError as exc:
        logger.warning("rate limit skipped, redis unavailable: %s", type(exc).__name__)
        return
    if count > limit.attempts:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many attempts. Please try again later.",
            headers={"Retry-After": str(max(wait, 1))},
        )


async def forgive(limit: Limit, *parts: str) -> None:
    """Take back one attempt that turned out to be fine."""
    key = limit.key(*parts)
    try:
        async with redis_client.pipeline(transaction=True) as pipe:
            pipe.decr(key)
            pipe.expire(key, limit.seconds, nx=True)
            await pipe.execute()
    except RedisError as exc:
        logger.warning("rate limit skipped, redis unavailable: %s", type(exc).__name__)


async def reset(limit: Limit, *parts: str) -> None:
    try:
        await redis_client.delete(limit.key(*parts))
    except RedisError as exc:
        logger.warning("rate limit skipped, redis unavailable: %s", type(exc).__name__)
