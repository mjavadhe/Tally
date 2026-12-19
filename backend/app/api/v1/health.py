# HiShot Tally — Health Check Endpoints

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session

router = APIRouter()


@router.get("/health", tags=["health"])
async def health_check():
    """Basic health check."""
    return {"status": "ok", "service": "hishot-tally-backend"}


@router.get("/health/db", tags=["health"])
async def health_check_db(session: AsyncSession = Depends(get_session)):
    """Database connectivity check."""
    try:
        await session.execute(text("SELECT 1"))
        return {"status": "ok", "database": "connected"}
    except Exception as e:
        return {"status": "error", "database": "disconnected", "error": str(e)}


@router.get("/health/redis", tags=["health"])
async def health_check_redis():
    """Redis connectivity check."""
    try:
        from app.core.config import settings
        import redis.asyncio as redis
        client = redis.from_url(settings.redis_url_resolved, decode_responses=True)
        await client.ping()
        await client.close()
        return {"status": "ok", "redis": "connected"}
    except Exception as e:
        return {"status": "error", "redis": "disconnected", "error": str(e)}