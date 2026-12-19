# HiShot Tally — Voter Participation Model
# Status tracking only — NO candidate selections, NO receipt_hash

import enum
from datetime import date, datetime
from uuid import uuid4

from sqlalchemy import Date, DateTime, Enum, ForeignKey, Index, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class ParticipationState(str, enum.Enum):
    """Voter participation state."""
    NOT_STARTED = "not_started"
    LOGGED_IN = "logged_in"
    DRAFT = "draft"
    SUBMITTED = "submitted"
    BLOCKED = "blocked"


class VoterParticipation(Base):
    """
    Tracks voter participation status.
    CRITICAL: No link to ballot selections. No receipt_hash.
    Only knows: voter voted (or not), weight snapshot, coarse date.
    """

    __tablename__ = "voter_participation"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    voter_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("voters.id", ondelete="CASCADE"),
        nullable=False,
    )
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Weight snapshot at time of vote (immutable after submission)
    weight_snapshot: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Participation state
    state: Mapped[ParticipationState] = mapped_column(
        Enum(ParticipationState, native_enum=False),
        nullable=False,
        default=ParticipationState.NOT_STARTED,
        index=True,
    )

    # Coarse submission date (DATE only, no time — Asia/Tehran)
    coarse_submitted_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    # Receipt hash REMOVED — stored only on ballots table
    # This ensures no join path between voter identity and ballot selections

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Relationships
    voter: Mapped["Voter"] = relationship(back_populates="participations")
    election: Mapped["Election"] = relationship(back_populates="voter_participations")

    # Constraints
    __table_args__ = (
        # One participation record per voter per election
        UniqueConstraint("voter_id", "election_id", name="uq_participation_voter_election"),
        # Unique constraint for submitted state (one final ballot per voter)
        Index("uq_participation_submitted", "voter_id", "election_id", unique=True,
              postgresql_where=state == ParticipationState.SUBMITTED),
        Index("ix_participation_election_state", "election_id", "state"),
        Index("ix_participation_election_date", "election_id", "coarse_submitted_date"),
    )

    def __repr__(self) -> str:
        return f"<VoterParticipation(voter_id={self.voter_id}, election_id={self.election_id}, state={self.state.value})>"