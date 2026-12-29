"""Passes on that someone is typing. Nothing is stored, and the text is never sent."""

import asyncio
import time

from app.core.db import SessionLocal
from app.schemas.conversations import Typing, TypingSignal
from app.services.live_line import send_to_users, sio
from app.services.blocking import is_closed
from app.services.members import member_ids

# Per connection. Someone typing normally sends about one every 2 to 3 seconds.
SIGNALS = 20
SECONDS = 10


@sio.event
async def typing(sid: str, *data: object) -> None:
    try:
        (raw,) = data
        signal = TypingSignal.model_validate(raw)
    except ValueError:  # Also covers pydantic's own error.
        return
    async with sio.session(sid) as connection:
        now = time.monotonic()
        recent = [t for t in connection.get("typing", []) if t > now - SECONDS]
        if len(recent) >= SIGNALS:
            return
        connection["typing"] = [*recent, now]
        user_id = connection["user_id"]
        in_turn = connection.setdefault("typing_in_turn", asyncio.Lock())

    # One at a time, or "stopped" could overtake "typing" and leave it showing.
    async with in_turn:
        # Looked up every time, so people who left can't be seen typing.
        async with SessionLocal() as session:
            members = await member_ids(session, signal.conversation_id)
            closed = await is_closed(session, signal.conversation_id)
        if user_id not in members or closed:
            return
        others = [member for member in members if member != user_id]
        await send_to_users(
            others, "typing", Typing(user_id=user_id, **signal.model_dump())
        )
