# HiShot Tally — Ballot Models
# Ballot selections stored separately — NO voter_id, NO foreign key to voter_participation

from datetime import date, datetime
from uuid import uuid4

from sqlalchemy import Date, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Ballot(Base):
    """
    Final submitted ballot.
    CRITICAL: No voter_id, no FK to voter_participation.
    Linked to voter only via receipt_hash (known to voter, not admin).
    """

    __tablename__ = "ballots"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Weight snapshot at vote time (immutable)
    weight: Mapped[int] = mapped_column(Integer, nullable=False)

    # Receipt hash for voter verification (SHA-256 of receipt code)
    # This is the ONLY link between voter_participation and ballots
    # Voter knows the receipt code; admin sees only the hash
    receipt_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)

    # Coarse submission date (DATE only, no time — Asia/Tehran)
    submitted_date: Mapped[date] = mapped_column(Date, nullable=False)

    # Idempotency key for final submission (prevents duplicate ballots)
    idempotency_key: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)

    # Internal timestamp (NOT exported, NOT shown to anyone)
    # Used only for debugging/internal ordering
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    election: Mapped["Election"] = relationship(back_populates="ballots")
    selections: Mapped[list["BallotSelection"]] = relationship(back_populates="ballot", lazy="selectin", cascade="all, delete-orphan")

    # Constraints
    __table_args__ = (
        Index("ix_ballots_election_date", "election_id", "submitted_date"),
        Index("ix_ballots_election_receipt", "election_id", "receipt_hash"),
    )

    def __repr__(self) -> str:
        return f"<Ballot(id={self.id}, election_id={self.election_id}, weight={self.weight}, date={self.submitted_date})>"


class BallotSelection(Base):
    """Individual candidate selection within a ballot."""

    __tablename__ = "ballot_selections"

    ballot_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("ballots.id", ondelete="CASCADE"),
        primary_key=True,
    )
    candidate_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("candidates.id", ondelete="CASCADE"),
        primary_key=True,
    )

    # Relationships
    ballot: Mapped["Ballot"] = relationship(back_populates="selections")
    candidate: Mapped["Candidate"] = relationship(back_populates="ballot_selections")

    def __repr__(self) -> str:
        return f"<BallotSelection(ballot_id={self.ballot_id}, candidate_id={self.candidate_id})>"