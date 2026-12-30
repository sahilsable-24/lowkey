"""The live line to people's browsers, and sending something down it."""

import asyncio
import uuid
from collections.abc import Awaitable, Callable, Iterable
from urllib.parse import urlsplit

import socketio
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.redis import GIVE_UP_QUICKLY, redis_client

# Copies of the server pass live events to each other through Redis. Each copy reaches its
# own people first, so without Redis only people on other copies miss out.
# Redis shares channels between all its databases, so the name keeps them apart.
CHANNEL = f"live:{redis_client.connection_pool.connection_kwargs.get('db', 0)}"


class OtherCopies(socketio.AsyncRedisManager):
    """The library's link between copies, which can also end connections everywhere."""

    # Set by `realtime`: ends the connections in a room on this copy.
    hang_up_here: Callable[[str], Awaitable[None]]

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self._hanging_up: set[asyncio.Task] = set()

    async def tell_to_hang_up(self, room: str) -> None:
        """Without Redis the others don't hear it. This logs that, and never fails."""
        await self._publish(
            {
                "method": "close_room",
                "room": room,
                "namespace": "/",
                "host_id": self.host_id,
            }
        )

    async def _handle_close_room(self, message: dict) -> None:
        # The library would only empty the room and leave the connections open.
        # Not waited for, or one stuck connection would hold up all live events.
        task = asyncio.create_task(self.hang_up_here(message["room"]))
        self._hanging_up.add(task)
        task.add_done_callback(self._hanging_up.discard)


other_copies = OtherCopies(
    str(get_settings().redis_url),
    channel=CHANNEL,
    redis_options=dict(GIVE_UP_QUICKLY),
)


def is_same_host(origin: str | None, environ: dict) -> bool:
    """Whether a page comes from our own website, over http or https."""
    host = environ.get("HTTP_X_FORWARDED_HOST") or environ.get("HTTP_HOST")
    return bool(origin and host) and urlsplit(origin).netloc == host


# By default it refuses other websites, so they can't connect using someone's login.
# While developing, the website is also opened over https for phones, but it doesn't pass
# that on, and the default would refuse it.
sio = socketio.AsyncServer(
    async_mode="asgi",
    client_manager=other_copies,
    cors_allowed_origins=is_same_host if get_settings().env == "development" else None,
)


def user_room(user_id: uuid.UUID) -> str:
    return f"user:{user_id}"


async def send_to_users(
    user_ids: Iterable[uuid.UUID], event: str, data: BaseModel | None = None
) -> None:
    """Reach every connected device of these people. Others simply miss it."""
    rooms = [user_room(user_id) for user_id in user_ids]
    # An empty list would mean everyone.
    if rooms:
        content = data.model_dump(mode="json") if data else None
        await sio.emit(event, content, to=rooms)


async def nudge_friends(*user_ids: uuid.UUID) -> None:
    """Tell their devices to fetch their requests and chats again. Carries no details.

    Never nudge someone about a request of theirs that was declined, except for what
    they did themselves: it would give the decline away.
    """
    await send_to_users(user_ids, "friends:changed")
