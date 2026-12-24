"""The live connection: how messages reach people without them asking."""

import asyncio
import logging
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from http.cookies import CookieError, SimpleCookie

import socketio
from pydantic import BaseModel
from socketio.exceptions import ConnectionRefusedError

from app.core.db import SessionLocal
from app.services import refresh_tokens
from app.services.security import ACCESS_COOKIE, AccessToken, read_access_token

logger = logging.getLogger("lowkey")

# By default it refuses other websites, so they can't connect using someone's login.
sio = socketio.AsyncServer(async_mode="asgi")
realtime_app = socketio.ASGIApp(sio, socketio_path="socket.io")

# Seconds to wait for a connection that is still being set up.
SETUP_LIMIT = 5

# Connection id -> the timer that ends it when its access token expires.
_timers: dict[str, asyncio.Task] = {}


def login_room(login_id: uuid.UUID) -> str:
    return f"login:{login_id}"


def user_room(user_id: uuid.UUID) -> str:
    return f"user:{user_id}"


async def send_to_users(
    user_ids: Iterable[uuid.UUID], event: str, data: BaseModel
) -> None:
    """Reach every connected device of these people. Others simply miss it."""
    rooms = [user_room(user_id) for user_id in user_ids]
    # An empty list would mean everyone.
    if rooms:
        await sio.emit(event, data.model_dump(mode="json"), to=rooms)


async def hang_up(login_id: uuid.UUID) -> None:
    """End every live connection from one login. Call after the login is cancelled."""
    # Only finds connections on this server; revisit when there is more than one.
    sids = [s for s, _ in sio.manager.get_participants("/", login_room(login_id))]
    # Together, so one that is stuck or fails doesn't keep the others open.
    results = await asyncio.gather(*map(_end, sids), return_exceptions=True)
    for error in results:
        if isinstance(error, Exception):
            logger.error("could not end a live connection", exc_info=error)


async def _end(sid: str) -> None:
    try:
        # The library ignores hanging up on a connection that is still being set up.
        async with asyncio.timeout(SETUP_LIMIT):
            while sio.manager.is_pre_connected(sid, "/"):
                await asyncio.sleep(0.01)
    except TimeoutError:
        # Forget it, so that `connect` fails if it ever finishes.
        await sio.manager.disconnect(sid, "/", ignore_queue=True)
        return
    await sio.disconnect(sid)


def _access_token(environ: dict) -> AccessToken | None:
    try:
        cookie = SimpleCookie(environ.get("HTTP_COOKIE", "")).get(ACCESS_COOKIE)
    except CookieError:
        return None
    return read_access_token(cookie.value) if cookie else None


async def _hang_up_at(sid: str, when: datetime) -> None:
    await asyncio.sleep((when - datetime.now(UTC)).total_seconds())
    # Forget the timer first, or `disconnect` below would cancel it while it runs.
    _timers.pop(sid, None)
    await sio.disconnect(sid)


@sio.event
async def connect(sid: str, environ: dict, auth: object = None) -> None:
    access = _access_token(environ)
    if access is None:
        raise ConnectionRefusedError("Please log in.")
    try:
        await _set_up(sid, access)
    except ConnectionRefusedError:
        raise
    except Exception:
        # The library only clears away connections that are refused with its own error.
        logger.exception("setting up a live connection failed")
        raise ConnectionRefusedError("Something went wrong.") from None


async def _set_up(sid: str, access: AccessToken) -> None:
    # Join before checking. A logout at this moment is then noticed either by the check
    # or by `hang_up`, never missed by both.
    await sio.enter_room(sid, login_room(access.login_id))
    async with SessionLocal() as session:
        # Deleting an account deletes its logins too.
        active = await refresh_tokens.is_active(session, access.login_id)
    if not active:
        raise ConnectionRefusedError("Please log in.")
    # Later events use this, never an id sent by the browser.
    await sio.save_session(sid, {"user_id": access.user_id})
    await sio.enter_room(sid, user_room(access.user_id))
    _timers[sid] = asyncio.create_task(_hang_up_at(sid, access.expires_at))


@sio.event
async def disconnect(sid: str, reason: str) -> None:
    timer = _timers.pop(sid, None)
    if timer:
        timer.cancel()
