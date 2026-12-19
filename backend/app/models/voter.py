# HiShot Tally — Voter Model

import enum
from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, Enum, ForeignKey, Index, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class VoterStatus(str, enum.Enum):
    """Voter status in the election."""
    ACTIVE = "active"
    BLOCKED = "blocked"
    LATE_ADDED = "late_added"  # Added after OPEN via audited admin action


class Voter(Base):
    """Eligible voter for an election."""

    __tablename__ = "voters"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Identity
    display_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mobile_normalized: Mapped[str] = mapped_column(String(20), nullable=False, index=True)

    # Weight (office area in m², rounded to integer at import)
    weight: Mapped[int] = mapped_column(nullable=False)

    # Status
    status: Mapped[VoterStatus] = mapped_column(
        Enum(VoterStatus, native_enum=False),
        nullable=False,
        default=VoterStatus.ACTIVE,
        index=True,
    )

    # Extra data (for future extensibility)
    extra_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    # Can store: national_id (hashed), email, clinic_name, etc.

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Relationships
    election: Mapped["Election"] = relationship(back_populates="voters")
    participations: Mapped[list["VoterParticipation"]] = relationship(back_populates="voter", lazy="selectin")
    sessions: Mapped[list["VoterSession"]] = relationship(back_populates="voter", lazy="selectin", cascade="all, delete-orphan")
    draft_selections: Mapped[list["DraftSelection"]] = relationship(back_populates="voter", lazy="selectin", cascade="all, delete-orphan")
    otp_challenges: Mapped[list["OTPChallenge"]] = relationship(back_populates="voter", lazy="selectin", cascade="all, delete-orphan")

    # Constraints
    __table_args__ = (
        UniqueConstraint("election_id", "mobile_normalized", name="uq_voter_election_mobile"),
        Index("ix_voters_election_status", "election_id", "status"),
        Index("ix_voters_election_mobile", "election_id", "mobile_normalized"),
    )

    def __repr__(self) -> str:
        return f"<Voter(id={self.id}, election_id={self.election_id}, name={self.display_name!r}, weight={self.weight})>"