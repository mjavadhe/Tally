# HiShot Tally — Session Models

from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class VoterSession(Base):
    """Active voter session (server-side, Redis-backed with DB persistence)."""

    __tablename__ = "voter_sessions"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    voter_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("voters.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Session token (stored hashed in Redis, plaintext in cookie)
    session_token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)

    # Device fingerprint for session binding
    device_fingerprint: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # CSRF token for form submissions
    csrf_token: Mapped[str] = mapped_column(String(64), nullable=False)

    # Status
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    voter: Mapped["Voter"] = relationship(back_populates="sessions")

    # Constraints
    __table_args__ = (
        Index("ix_voter_sessions_voter_election", "voter_id", "election_id"),
        Index("ix_voter_sessions_token", "session_token_hash"),
    )

    def __repr__(self) -> str:
        return f"<VoterSession(voter_id={self.voter_id}, election_id={self.election_id}, revoked={self.revoked_at is not None})>"


class AdminSession(Base):
    """Active admin session."""

    __tablename__ = "admin_sessions"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    admin_user_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("admin_users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    session_token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    csrf_token: Mapped[str] = mapped_column(String(64), nullable=False)

    ip: Mapped[str | None] = mapped_column(String(45), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(500), nullable=True)

    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    admin_user: Mapped["AdminUser"] = relationship(back_populates="sessions")

    # Constraints
    __table_args__ = (
        Index("ix_admin_sessions_token", "session_token_hash"),
    )

    def __repr__(self) -> str:
        return f"<AdminSession(admin_user_id={self.admin_user_id}, revoked={self.revoked_at is not None})>"