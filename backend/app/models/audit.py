# HiShot Tally — Audit Log Model
# Append-only, hash-chained for tamper evidence

from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class AuditLog(Base):
    """Immutable audit log with hash chain."""

    __tablename__ = "audit_log"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    election_id: Mapped[UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Actor
    actor_type: Mapped[str] = mapped_column(String(50), nullable=False)  # "admin" | "voter" | "system"
    actor_id: Mapped[str | None] = mapped_column(String(100), nullable=True)  # admin_user_id or voter_id

    # Event
    event_type: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    # Examples: election_created, election_opened, voter_imported, voter_voted,
    # election_paused, election_closed, election_finalized, admin_login,
    # backup_code_issued, voter_blocked, settings_changed

    # Payload (structured, JSON)
    payload_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    # Hash chain
    prev_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    # hash = SHA256(prev_hash || event_type || payload_json || created_at)
    hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)

    # Timestamp
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    election: Mapped["Election"] = relationship(back_populates="audit_logs")

    # Constraints
    __table_args__ = (
        Index("ix_audit_log_election_created", "election_id", "created_at"),
        Index("ix_audit_log_actor", "actor_type", "actor_id"),
    )

    def __repr__(self) -> str:
        return f"<AuditLog(id={self.id}, election_id={self.election_id}, event={self.event_type})>"