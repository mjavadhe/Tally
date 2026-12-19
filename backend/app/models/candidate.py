# HiShot Tally — Candidate Model

from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Candidate(Base):
    """Candidate in an election."""

    __tablename__ = "candidates"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Basic info
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    photo_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Display order (admin-defined, or randomized per voter at runtime)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Relationships
    election: Mapped["Election"] = relationship(back_populates="candidates")
    ballot_selections: Mapped[list["BallotSelection"]] = relationship(back_populates="candidate", lazy="selectin")

    # Constraints
    __table_args__ = (
        Index("ix_candidates_election_order", "election_id", "display_order"),
    )

    def __repr__(self) -> str:
        return f"<Candidate(id={self.id}, election_id={self.election_id}, name={self.name!r})>"