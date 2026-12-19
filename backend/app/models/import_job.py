# HiShot Tally — Import Job Model

import enum
from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, Enum, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class ImportStatus(str, enum.Enum):
    PENDING = "pending"
    PREVIEW = "preview"  # Parsed, validation done, awaiting commit
    COMMITTED = "committed"
    FAILED = "failed"
    ROLLED_BACK = "rolled_back"


class ImportJob(Base):
    """Voter list import tracking."""

    __tablename__ = "import_jobs"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # File info
    file_hash: Mapped[str] = mapped_column(String(64), nullable=False)  # SHA-256
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)

    # Parsed data
    total_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    valid_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    invalid_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    # Column mapping used
    column_mapping_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    # Validation report
    validation_report_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    # Structure:
    # {
    #   "errors": [{"row": 5, "field": "mobile", "message": "invalid format"}],
    #   "warnings": [{"row": 10, "field": "weight", "message": "rounded from 87.5 to 88"}],
    #   "duplicates": [{"mobile": "09123456789", "rows": [3, 7]}],
    #   "summary": {"total": 100, "valid": 95, "invalid": 5, "duplicates": 2}
    # }

    # Status
    status: Mapped[ImportStatus] = mapped_column(
        Enum(ImportStatus, native_enum=False),
        nullable=False,
        default=ImportStatus.PENDING,
        index=True,
    )

    # Committed by
    committed_by: Mapped[str | None] = mapped_column(String(100), nullable=True)
    committed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Relationships
    election: Mapped["Election"] = relationship(back_populates="import_jobs")

    # Constraints
    __table_args__ = (
        Index("ix_import_election_status", "election_id", "status"),
    )

    def __repr__(self) -> str:
        return f"<ImportJob(id={self.id}, election_id={self.election_id}, status={self.status.value}, rows={self.total_rows})>"