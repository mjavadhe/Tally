# HiShot Tally — Draft Selection Model

from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class DraftSelection(Base):
    """Temporary voter selections (editable, not counted)."""

    __tablename__ = "draft_selections"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    voter_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("voters.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,  # One draft per voter
        index=True,
    )
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Candidate IDs (JSON array of UUIDs)
    candidate_ids: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Relationships
    voter: Mapped["Voter"] = relationship(back_populates="draft_selections")

    # Constraints
    __table_args__ = (
        Index("ix_draft_voter_election", "voter_id", "election_id"),
    )

    def __repr__(self) -> str:
        return f"<DraftSelection(voter_id={self.voter_id}, candidates={len(self.candidate_ids)})>"