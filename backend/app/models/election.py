# HiShot Tally — Election Model

import enum
from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, Enum, ForeignKey, Index, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class ElectionState(str, enum.Enum):
    """Election lifecycle states."""
    DRAFT = "draft"
    CONFIGURED = "configured"
    SCHEDULED = "scheduled"
    OPEN = "open"
    PAUSED = "paused"
    CLOSED = "closed"
    FINALIZED = "finalized"


class Election(Base):
    """Election configuration and state."""

    __tablename__ = "elections"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    organization_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Basic info
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    welcome_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    # State machine
    state: Mapped[ElectionState] = mapped_column(
        Enum(ElectionState, native_enum=False),
        nullable=False,
        default=ElectionState.DRAFT,
        index=True,
    )

    # Rules (configurable per election)
    rules_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    # Expected keys:
    # - max_selections: int (default 5)
    # - winners_count: int (default 5)
    # - tiebreak_rule: "voters_count_then_lottery" | "lottery_only"
    # - ballot_order: "randomized_per_voter" | "alphabetical" | "admin_defined"
    # - empty_ballot_allowed: bool (default True with extra confirmation)
    # - otp_length: int (default 6)
    # - otp_expiry_minutes: int (default 3)
    # - otp_resend_cooldown_seconds: int (default 60)
    # - otp_max_attempts: int (default 3)
    # - quorum_enabled: bool (default False)
    # - quorum_percentage: int (default 50)
    # - participation_threshold_enabled: bool (default False)
    # - participation_threshold_percentage: int (default 0)

    # Settings
    settings_json: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    # Expected keys:
    # - branding: {logo_path, primary_color, organization_name}
    # - display_token_enabled: bool
    # - sms_fallback_enabled: bool

    # Timezone (IANA)
    timezone: Mapped[str] = mapped_column(String(50), nullable=False, default="Asia/Tehran")

    # Scheduling
    scheduled_open_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    scheduled_close_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Public access
    public_slug: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    display_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)

    # Finalization
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finalized_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # finalized_hash = SHA256(canonical_results_json) — for integrity verification

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Relationships
    organization: Mapped["Organization"] = relationship(back_populates="elections")
    candidates: Mapped[list["Candidate"]] = relationship(back_populates="election", lazy="selectin", cascade="all, delete-orphan")
    voters: Mapped[list["Voter"]] = relationship(back_populates="election", lazy="selectin", cascade="all, delete-orphan")
    voter_participations: Mapped[list["VoterParticipation"]] = relationship(back_populates="election", lazy="selectin")
    ballots: Mapped[list["Ballot"]] = relationship(back_populates="election", lazy="selectin")
    score_snapshots: Mapped[list["ScoreSnapshot"]] = relationship(back_populates="election", lazy="selectin")
    audit_logs: Mapped[list["AuditLog"]] = relationship(back_populates="election", lazy="selectin")
    import_jobs: Mapped[list["ImportJob"]] = relationship(back_populates="election", lazy="selectin")
    display_tokens: Mapped[list["DisplayToken"]] = relationship(back_populates="election", lazy="selectin")

    # Constraints
    __table_args__ = (
        Index("ix_elections_org_state", "organization_id", "state"),
        Index("ix_elections_scheduled_open", "scheduled_open_at"),
        Index("ix_elections_scheduled_close", "scheduled_close_at"),
    )

    def __repr__(self) -> str:
        return f"<Election(id={self.id}, title={self.title!r}, state={self.state.value})>"

    # Helper properties
    @property
    def max_selections(self) -> int:
        return self.rules_json.get("max_selections", 5)

    @property
    def winners_count(self) -> int:
        return self.rules_json.get("winners_count", 5)

    @property
    def tiebreak_rule(self) -> str:
        return self.rules_json.get("tiebreak_rule", "voters_count_then_lottery")

    @property
    def ballot_order(self) -> str:
        return self.rules_json.get("ballot_order", "randomized_per_voter")

    @property
    def empty_ballot_allowed(self) -> bool:
        return self.rules_json.get("empty_ballot_allowed", True)

    @property
    def is_voting_open(self) -> bool:
        return self.state == ElectionState.OPEN

    @property
    def is_voting_active(self) -> bool:
        return self.state in (ElectionState.OPEN, ElectionState.PAUSED)

    @property
    def is_finalized(self) -> bool:
        return self.state == ElectionState.FINALIZED