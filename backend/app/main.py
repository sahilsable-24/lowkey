import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.core.config import get_settings
from app.core.redis import redis_client
from app.routers import (
    auth,
    blocks,
    conversations,
    friends,
    groups,
    invites,
    joining,
    leaving,
    users,
)

# Loading it is what makes the live connection listen for typing.
from app.services import typing_signal  # noqa: F401
from app.services.realtime import realtime_app

logger = logging.getLogger("lowkey")

@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logging.basicConfig(level=settings.log_level)
    logger.info("api starting, env=%s", settings.env)
    yield
    await redis_client.aclose()
    logger.info("api shutting down")

app = FastAPI(title="Lowkey API", lifespan=lifespan)
app.include_router(auth.router)
app.include_router(users.router)
app.include_router(conversations.router)
app.include_router(friends.router)
app.include_router(blocks.router)
app.include_router(groups.router)
app.include_router(invites.router)
app.include_router(joining.router)
app.include_router(leaving.router)
app.mount("/socket.io", realtime_app)

@app.get("/health")
async def health() -> dict[str,str]:
    return {"status":"ok"}