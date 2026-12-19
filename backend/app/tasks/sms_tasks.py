# HiShot Tally — SMS Background Tasks

from celery import shared_task
from app.services.sms import send_otp_sms
import structlog

logger = structlog.get_logger()


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=300,
    retry_kwargs={"max_retries": 3},
    queue="sms",
)
async def send_otp_sms_task(self, mobile: str, code: str, election_title: str) -> bool:
    """Send OTP SMS asynchronously with retries."""
    logger.info("sms_task_started", mobile=mobile, election_title=election_title)
    try:
        success = await send_otp_sms(mobile, code, election_title)
        if success:
            logger.info("sms_task_success", mobile=mobile)
        else:
            logger.warning("sms_task_failed", mobile=mobile)
        return success
    except Exception as e:
        logger.error("sms_task_exception", mobile=mobile, error=str(e))
        raise