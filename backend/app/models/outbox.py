# HiShot Tally — Outbox Event Model
# Reliable real-time event publishing (transactional outbox pattern)

from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class OutboxEvent(Base):
    """Events to be published to Redis Pub/Sub (written in same DB transaction)."""

    __tablename__ = "outbox_events"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    election_id: Mapped[UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Event identification
    event_type: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    # Types: ballot_finalized, election_opened, election_paused, election_closed,
    # election_finalized, voter_participation_updated, score_updated

    # Payload
    payload_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    # Sequence number for ordering (per election)
    seq_num: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True)

    # Publishing status
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    publish_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_error: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Constraints
    __table_args__ = (
        # Unique sequence per election for ordering
        Index("uq_outbox_election_seq", "election_id", "seq_num", unique=True),
        Index("ix_outbox_unpublished", "published_at", "created_at",
              postgresql_where=published_at.is_(None)),
    )

    def __repr__(self) -> str:
        return f"<OutboxEvent(id={self.id}, type={self.event_type}, seq={self.seq_num}, published={self.published_at is not None})>"