from fastapi import FastAPI
import logging
from contextlib import asynccontextmanager
from app.config import get_settings

logger = logging.getLogger("lowkey")

@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logging.basicConfig(level=settings.log_level)
    logger.info("api starting, env=%s", settings.env)
    yield
    logger.info("api shutting down")   

app = FastAPI(title="Lowkey API", lifespan=lifespan)

@app.get("/health")
async def health() -> dict[str,str]:
    return {"status":"ok"}