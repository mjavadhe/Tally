# HiShot Tally — Scoring Background Tasks

from celery import shared_task
from sqlalchemy import select
from app.core.database import create_session
from app.models.election import Election, ElectionState
from app.services.scoring import compute_and_store_scores, verify_scores
import structlog

logger = structlog.get_logger()


@shared_task(queue="scoring")
async def recompute_all_open_elections() -> dict:
    """Recompute scores for all OPEN elections."""
    session = create_session()
    try:
        result = await session.execute(
            select(Election).where(Election.state == ElectionState.OPEN)
        )
        elections = result.scalars().all()

        results = {}
        for election in elections:
            try:
                await compute_and_store_scores(election.id)
                results[str(election.id)] = "ok"
            except Exception as e:
                logger.error("recompute_failed", election_id=str(election.id), error=str(e))
                results[str(election.id)] = f"error: {e}"

        return {"processed": len(elections), "results": results}
    finally:
        await session.close()


@shared_task(queue="scoring")
async def verify_all_elections() -> dict:
    """Verify score integrity for all non-DRAFT elections."""
    session = create_session()
    try:
        result = await session.execute(
            select(Election).where(Election.state != ElectionState.DRAFT)
        )
        elections = result.scalars().all()

        results = {}
        for election in elections:
            try:
                is_valid, discrepancies = await verify_scores(election.id)
                if not is_valid:
                    logger.warning("score_verification_failed", election_id=str(election.id), discrepancies=discrepancies)
                    results[str(election.id)] = {"valid": False, "discrepancies": discrepancies}
                else:
                    results[str(election.id)] = {"valid": True}
            except Exception as e:
                logger.error("verification_exception", election_id=str(election.id), error=str(e))
                results[str(election.id)] = {"valid": False, "error": str(e)}

        return {"checked": len(elections), "results": results}
    finally:
        await session.close()