# HiShot Tally — Observer API (Stub)

from fastapi import APIRouter

router = APIRouter(prefix="/observer", tags=["observer"])


@router.get("/health")
async def observer_health():
    """Observer health check."""
    return {"status": "ok", "message": "Observer API stub"}