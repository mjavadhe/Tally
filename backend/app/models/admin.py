# HiShot Tally — Admin User Model

import enum
from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, Enum, ForeignKey, Index, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class AdminRole(str, enum.Enum):
    """Admin roles."""
    SUPER_ADMIN = "super_admin"
    ELECTION_ADMIN = "election_admin"
    OBSERVER = "observer"


class AdminUser(Base):
    """Platform admin users."""

    __tablename__ = "admin_users"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    organization_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)

    role: Mapped[AdminRole] = mapped_column(
        Enum(AdminRole, native_enum=False),
        nullable=False,
        default=AdminRole.ELECTION_ADMIN,
    )

    # TOTP 2FA
    totp_secret: Mapped[str | None] = mapped_column(String(32), nullable=True)
    totp_enabled: Mapped[bool] = mapped_column(default=False, nullable=False)
    totp_enforced: Mapped[bool] = mapped_column(default=False, nullable=False)  # For super_admins

    # Account status
    is_active: Mapped[bool] = mapped_column(default=True, nullable=False)
    is_superadmin: Mapped[bool] = mapped_column(default=False, nullable=False)
    failed_login_attempts: Mapped[int] = mapped_column(default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    must_change_password: Mapped[bool] = mapped_column(default=False, nullable=False)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Relationships
    organization: Mapped["Organization"] = relationship(back_populates="admin_users")
    sessions: Mapped[list["AdminSession"]] = relationship(back_populates="admin_user", lazy="selectin", cascade="all, delete-orphan")

    # Constraints
    __table_args__ = (
        UniqueConstraint("email", name="uq_admin_email"),
        Index("ix_admin_users_org_role", "organization_id", "role"),
    )

    def __repr__(self) -> str:
        return f"<AdminUser(id={self.id}, email={self.email!r}, role={self.role.value})>"