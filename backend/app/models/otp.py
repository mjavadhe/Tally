# HiShot Tally — OTP Challenge Model

from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class OTPChallenge(Base):
    """One-time password challenge for voter authentication."""

    __tablename__ = "otp_challenges"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    voter_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("voters.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Hashed OTP code (SHA-256)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    # Expiry
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)

    # Attempt tracking
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=3)

    # Consumption
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Rate limiting context
    ip: Mapped[str | None] = mapped_column(String(45), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    voter: Mapped["Voter"] = relationship(back_populates="otp_challenges")

    # Constraints
    __table_args__ = (
        Index("ix_otp_voter_expires", "voter_id", "expires_at"),
    )

    def __repr__(self) -> str:
        return f"<OTPChallenge(voter_id={self.voter_id}, expires_at={self.expires_at}, consumed={self.consumed_at is not None})>"