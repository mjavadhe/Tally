# HiShot Tally — Celery App Configuration

from celery import Celery
from celery.schedules import crontab

from app.core.config import settings

celery_app = Celery(
    "hishot_tally",
    broker=settings.redis_url_resolved,
    backend=settings.redis_url_resolved,
    include=[
        "app.tasks.sms_tasks",
        "app.tasks.scoring_tasks",
        "app.tasks.realtime_tasks",
        "app.tasks.export_tasks",
        "app.tasks.cleanup_tasks",
    ],
)

# Configuration
celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="Asia/Tehran",
    enable_utc=True,
    task_track_started=True,
    task_time_limit=300,
    task_soft_time_limit=240,
    worker_prefetch_multiplier=4,
    worker_max_tasks_per_child=1000,
    result_expires=3600,
    beat_schedule={
        # Periodic score recomputation (every 30 seconds during open elections)
        "recompute-scores": {
            "task": "app.tasks.scoring_tasks.recompute_all_open_elections",
            "schedule": 30.0,
        },
        # Daily cleanup of expired OTP challenges
        "cleanup-otp": {
            "task": "app.tasks.cleanup_tasks.cleanup_expired_otp",
            "schedule": crontab(hour=3, minute=0),
        },
        # Daily cleanup of old sessions
        "cleanup-sessions": {
            "task": "app.tasks.cleanup_tasks.cleanup_old_sessions",
            "schedule": crontab(hour=4, minute=0),
        },
        # Verify score integrity hourly
        "verify-scores": {
            "task": "app.tasks.scoring_tasks.verify_all_elections",
            "schedule": crontab(minute=0),
        },
    },
)

# Task routes
celery_app.conf.task_routes = {
    "app.tasks.sms_tasks.*": {"queue": "sms"},
    "app.tasks.export_tasks.*": {"queue": "exports"},
    "app.tasks.cleanup_tasks.*": {"queue": "cleanup"},
}

if __name__ == "__main__":
    celery_app.start()