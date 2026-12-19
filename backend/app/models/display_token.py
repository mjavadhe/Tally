# HiShot Tally — Display Token Model
# Hall display access tokens (revocable, scoped to election)

from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class DisplayToken(Base):
    """Token for hall display screen access."""

    __tablename__ = "display_tokens"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    election_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("elections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Token hash (SHA-256 of plain token)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)

    # Label for admin identification
    label: Mapped[str] = mapped_column(String(100), nullable=False)

    # Expiry
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Revocation
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_by: Mapped[str | None] = mapped_column(String(100), nullable=True)
    revoked_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # Creator
    created_by: Mapped[str] = mapped_column(String(100), nullable=False)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    election: Mapped["Election"] = relationship(back_populates="display_tokens")

    # Constraints
    __table_args__ = (
        Index("ix_display_token_election_active", "election_id", "revoked_at",
              postgresql_where=revoked_at.is_(None)),
    )

    def __repr__(self) -> str:
        return f"<DisplayToken(id={self.id}, election_id={self.election_id}, label={self.label!r})>"

    @property
    def is_valid(self) -> bool:
        """Check if token is currently valid."""
        if self.revoked_at:
            return False
        if self.expires_at and self.expires_at < datetime.now(self.expires_at.tzinfo):
            return False
        return True