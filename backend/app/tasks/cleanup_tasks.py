# HiShot Tally — Cleanup Background Tasks

from celery import shared_task
from datetime import datetime, timedelta
from sqlalchemy import delete, func
from app.core.config import settings
from app.core.database import create_session
from app.models.otp import OTPChallenge
from app.models.session import VoterSession, AdminSession
import structlog

logger = structlog.get_logger()


@shared_task(queue="cleanup")
async def cleanup_expired_otp() -> dict:
    """Delete expired OTP challenges."""
    session = create_session()
    try:
        cutoff = func.now() - func.make_interval(days=1)  # Older than 1 day

        result = await session.execute(
            delete(OTPChallenge)
            .where(OTPChallenge.expires_at < cutoff)
            .returning(OTPChallenge.id)
        )
        deleted = len(result.scalars().all())
        await session.commit()

        logger.info("otp_cleanup_completed", deleted=deleted)
        return {"deleted": deleted}
    finally:
        await session.close()


@shared_task(queue="cleanup")
async def cleanup_old_sessions() -> dict:
    """Delete old revoked sessions."""
    session = create_session()
    try:
        cutoff = func.now() - func.make_interval(days=settings.retention_voter_pii_days)

        # Voter sessions
        voter_result = await session.execute(
            delete(VoterSession)
            .where(
                VoterSession.revoked_at.is_not(None),
                VoterSession.revoked_at < cutoff,
            )
            .returning(VoterSession.id)
        )
        voter_deleted = len(voter_result.scalars().all())

        # Admin sessions
        admin_result = await session.execute(
            delete(AdminSession)
            .where(
                AdminSession.revoked_at.is_not(None),
                AdminSession.revoked_at < cutoff,
            )
            .returning(AdminSession.id)
        )
        admin_deleted = len(admin_result.scalars().all())

        await session.commit()

        logger.info("session_cleanup_completed", voter_deleted=voter_deleted, admin_deleted=admin_deleted)
        return {"voter_deleted": voter_deleted, "admin_deleted": admin_deleted}
    finally:
        await session.close()