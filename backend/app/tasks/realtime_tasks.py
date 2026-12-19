# HiShot Tally — Real-time Background Tasks

from celery import shared_task
from app.services.realtime import process_outbox_events
import structlog

logger = structlog.get_logger()


@shared_task(queue="realtime")
async def process_outbox_task() -> dict:
    """Process outbox events and publish to Redis."""
    try:
        await process_outbox_events()
        return {"status": "completed"}
    except Exception as e:
        logger.error("outbox_processing_failed", error=str(e))
        return {"status": "error", "error": str(e)}