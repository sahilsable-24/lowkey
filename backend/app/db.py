from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.config import get_settings


engine = create_async_engine(str(get_settings().database_url))
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)