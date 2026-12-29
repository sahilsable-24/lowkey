from redis.asyncio import Redis
from redis.asyncio.retry import Retry
from redis.backoff import NoBackoff

from app.core.config import get_settings

# Give up quickly: Redis is a helper, so the app must keep working without it.
GIVE_UP_QUICKLY = {
    "socket_connect_timeout": 0.5,
    "socket_timeout": 0.5,
    "retry": Retry(NoBackoff(), 0),
}

redis_client = Redis.from_url(
    str(get_settings().redis_url), decode_responses=True, **GIVE_UP_QUICKLY
)
