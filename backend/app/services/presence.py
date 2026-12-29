"""Who is online: anyone with at least one live connection.

Each person has a short list of connections in Redis. Every connection keeps renewing its
place, so if a server crashes, whoever was on it fades out instead of staying online
forever. If Redis is unavailable everyone looks offline, and nothing else is affected.
"""

import asyncio
import logging
import time
import uuid
from collections.abc import Collection

from redis.exceptions import RedisError

from app.core.db import SessionLocal
from app.core.redis import redis_client
from app.schemas.conversations import Presence
from app.services.blocking import blocks_around
from app.services.live_line import send_to_users, sio
from app.services.members import contact_ids

logger = logging.getLogger("lowkey")

# Seconds. A place lasts long enough to survive one renewal that fails.
RENEW_EVERY = 20
LASTS = 50
# Reloading the page or a short loss of signal shouldn't look like leaving.
GRACE = 5

# Connection id -> who it belongs to, the task that renews its place, and what ends it.
_staying: dict[str, tuple[uuid.UUID, asyncio.Task, asyncio.Event]] = {}
_leaving: set[asyncio.Task] = set()


def _key(user_id: uuid.UUID) -> str:
    return f"presence:{user_id}"


def arrived(sid: str, user_id: uuid.UUID) -> None:
    """Call when a connection is ready."""
    gone = asyncio.Event()
    _staying[sid] = user_id, asyncio.create_task(_stay(sid, user_id, gone)), gone


def left(sid: str) -> None:
    """Call when a connection has ended. Fine to call for one that never got ready."""
    if sid not in _staying:
        return
    user_id, renewing, gone = _staying.pop(sid)
    # Not cancelled: it may be telling people that this person is here, and another
    # device that just connected counts on that.
    gone.set()
    # Kept here until it is done, or Python may throw it away halfway.
    task = asyncio.create_task(_leave(sid, user_id, renewing))
    _leaving.add(task)
    task.add_done_callback(_leaving.discard)


async def who_is_online(user_ids: Collection[uuid.UUID]) -> set[uuid.UUID]:
    if not user_ids:
        return set()
    people = list(user_ids)
    try:
        async with redis_client.pipeline(transaction=False) as pipe:
            for user_id in people:
                pipe.zcount(_key(user_id), time.time(), "+inf")
            counts = await pipe.execute()
    except RedisError as exc:
        _warn(exc)
        return set()
    return {user_id for user_id, count in zip(people, counts, strict=True) if count}


async def _stay(sid: str, user_id: uuid.UUID, gone: asyncio.Event) -> None:
    while not gone.is_set():
        try:
            if await _renew(sid, user_id):
                await _announce(user_id)
        except RedisError as exc:
            _warn(exc)
        except Exception:
            logger.exception("could not announce who is online")
        try:
            async with asyncio.timeout(RENEW_EVERY):
                await gone.wait()
        except TimeoutError:
            pass
        # In case its end went unnoticed.
        if not gone.is_set() and not sio.manager.is_connected(sid, "/"):
            left(sid)
            return


async def _renew(sid: str, user_id: uuid.UUID) -> bool:
    """True if this person was offline until now."""
    key, now = _key(user_id), time.time()
    async with redis_client.pipeline(transaction=True) as pipe:
        pipe.zremrangebyscore(key, "-inf", now)
        pipe.zcard(key)
        pipe.zadd(key, {sid: now + LASTS})
        pipe.expire(key, LASTS)
        _, others, _, _ = await pipe.execute()
    return others == 0


async def _leave(sid: str, user_id: uuid.UUID, renewing: asyncio.Task) -> None:
    # A renewal that was under way must not put the place back afterwards.
    await asyncio.wait([renewing])
    try:
        # Still counts as here for a moment, for anyone who asks in the meantime.
        await redis_client.zadd(_key(user_id), {sid: time.time() + GRACE}, xx=True)
        await asyncio.sleep(GRACE)
        await redis_client.zrem(_key(user_id), sid)
        if not await who_is_online([user_id]):
            await _announce(user_id)
    except RedisError as exc:
        _warn(exc)
    except Exception:
        logger.exception("could not announce who is offline")


async def _announce(user_id: uuid.UUID) -> None:
    """Tell everyone who shares a chat with this person, except across a block."""
    async with SessionLocal() as session:
        contacts = set(await contact_ids(session, user_id))
        for people in await blocks_around(session, user_id):
            contacts -= people
    # Looked up last, so that what is sent is true at that moment.
    online = bool(await who_is_online([user_id]))
    await send_to_users(contacts, "presence", Presence(user_id=user_id, online=online))


def _warn(exc: RedisError) -> None:
    logger.warning("presence skipped, redis unavailable: %s", type(exc).__name__)
