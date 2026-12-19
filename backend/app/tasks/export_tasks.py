# HiShot Tally — Export Background Tasks

from celery import shared_task
from uuid import UUID
from app.services.exports import export_results_excel, export_results_pdf
import structlog

logger = structlog.get_logger()


@shared_task(queue="exports")
async def generate_excel_export(election_id: str) -> dict:
    """Generate Excel export for an election."""
    try:
        election_uuid = UUID(election_id)
        data = await export_results_excel(election_uuid)
        # In production, save to file storage and return URL
        # For now, return base64
        import base64
        return {
            "status": "completed",
            "election_id": election_id,
            "format": "excel",
            "data_base64": base64.b64encode(data).decode(),
            "size_bytes": len(data),
        }
    except Exception as e:
        logger.error("excel_export_failed", election_id=election_id, error=str(e))
        return {"status": "error", "error": str(e)}


@shared_task(queue="exports")
async def generate_pdf_export(election_id: str) -> dict:
    """Generate PDF export for an election."""
    try:
        election_uuid = UUID(election_id)
        data = await export_results_pdf(election_uuid)
        import base64
        return {
            "status": "completed",
            "election_id": election_id,
            "format": "pdf",
            "data_base64": base64.b64encode(data).decode(),
            "size_bytes": len(data),
        }
    except Exception as e:
        logger.error("pdf_export_failed", election_id=election_id, error=str(e))
        return {"status": "error", "error": str(e)}