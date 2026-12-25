"""The live line to people's browsers, and sending something down it."""

import uuid
from collections.abc import Iterable

import socketio
from pydantic import BaseModel

# By default it refuses other websites, so they can't connect using someone's login.
sio = socketio.AsyncServer(async_mode="asgi")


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
