# HiShot Tally — Score Snapshot Model
# Time-series data for live results charts

from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, Integer, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class ScoreSnapshot(Base):
    """Aggregated score snapshots for time-series charts."""

    __tablename__ = "score_snapshots"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    candidate_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("candidates.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Score at this snapshot
    score: Mapped[int] = mapped_column(Integer, nullable=False)

    # Bucket timestamp (e.g., 30-second buckets)
    bucket_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)

    # When this snapshot was recorded
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    election: Mapped["Election"] = relationship(back_populates="score_snapshots")
    candidate: Mapped["Candidate"] = relationship()

    # Constraints
    __table_args__ = (
        # One snapshot per candidate per bucket
        Index("uq_score_snapshot_election_candidate_bucket", "election_id", "candidate_id", "bucket_ts", unique=True),
        Index("ix_score_snapshot_election_bucket", "election_id", "bucket_ts"),
    )

    def __repr__(self) -> str:
        return f"<ScoreSnapshot(election_id={self.election_id}, candidate_id={self.candidate_id}, score={self.score}, bucket={self.bucket_ts})>"