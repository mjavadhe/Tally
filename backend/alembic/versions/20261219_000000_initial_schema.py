"""Initial schema for HiShot Tally

Revision ID: 000001
Revises:
Create Date: 2026-12-19 00:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "000001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Enable UUID extension
    op.execute('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"')

    # ========================================================================
    # organizations
    # ========================================================================
    op.create_table(
        "organizations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("slug", sa.String(100), nullable=False, unique=True),
        sa.Column("logo_path", sa.String(500), nullable=True),
        sa.Column("settings_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_organizations_slug", "organizations", ["slug"], unique=True)

    # ========================================================================
    # admin_users
    # ========================================================================
    op.create_table(
        "admin_users",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("role", sa.String(50), nullable=False, server_default="election_admin"),
        sa.Column("totp_secret", sa.String(32), nullable=True),
        sa.Column("totp_enabled", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("totp_enforced", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("is_superadmin", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("failed_login_attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("password_changed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("must_change_password", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_admin_users_organization_id", "admin_users", ["organization_id"])
    op.create_index("ix_admin_users_email", "admin_users", ["email"], unique=True)
    op.create_index("ix_admin_users_org_role", "admin_users", ["organization_id", "role"])

    # ========================================================================
    # admin_sessions
    # ========================================================================
    op.create_table(
        "admin_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("admin_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("admin_users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("session_token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("csrf_token", sa.String(64), nullable=False),
        sa.Column("ip", sa.String(45), nullable=True),
        sa.Column("user_agent", sa.String(500), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_admin_sessions_admin_user_id", "admin_sessions", ["admin_user_id"])
    op.create_index("ix_admin_sessions_token", "admin_sessions", ["session_token_hash"], unique=True)

    # ========================================================================
    # elections
    # ========================================================================
    op.create_table(
        "elections",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("welcome_message", sa.Text, nullable=True),
        sa.Column("state", sa.String(50), nullable=False, server_default="draft"),
        sa.Column("rules_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("settings_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("timezone", sa.String(50), nullable=False, server_default="Asia/Tehran"),
        sa.Column("scheduled_open_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("scheduled_close_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("public_slug", sa.String(100), nullable=False, unique=True),
        sa.Column("display_token_hash", sa.String(64), nullable=True),
        sa.Column("finalized_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finalized_hash", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_elections_organization_id", "elections", ["organization_id"])
    op.create_index("ix_elections_state", "elections", ["state"])
    op.create_index("ix_elections_public_slug", "elections", ["public_slug"], unique=True)
    op.create_index("ix_elections_display_token", "elections", ["display_token_hash"])
    op.create_index("ix_elections_scheduled_open", "elections", ["scheduled_open_at"])
    op.create_index("ix_elections_scheduled_close", "elections", ["scheduled_close_at"])
    op.create_index("ix_elections_org_state", "elections", ["organization_id", "state"])

    # ========================================================================
    # candidates
    # ========================================================================
    op.create_table(
        "candidates",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("photo_path", sa.String(500), nullable=True),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("display_order", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_candidates_election_id", "candidates", ["election_id"])
    op.create_index("ix_candidates_election_order", "candidates", ["election_id", "display_order"])

    # ========================================================================
    # voters
    # ========================================================================
    op.create_table(
        "voters",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("display_name", sa.String(255), nullable=False),
        sa.Column("mobile_normalized", sa.String(20), nullable=False),
        sa.Column("weight", sa.Integer, nullable=False),
        sa.Column("status", sa.String(50), nullable=False, server_default="active"),
        sa.Column("extra_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_voters_election_id", "voters", ["election_id"])
    op.create_index("ix_voters_mobile", "voters", ["mobile_normalized"])
    op.create_index("ix_voters_election_mobile", "voters", ["election_id", "mobile_normalized"], unique=True)
    op.create_index("ix_voters_election_status", "voters", ["election_id", "status"])

    # ========================================================================
    # voter_participation (NO receipt_hash, NO candidate selections)
    # ========================================================================
    op.create_table(
        "voter_participation",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("voter_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("voters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("weight_snapshot", sa.Integer, nullable=True),
        sa.Column("state", sa.String(50), nullable=False, server_default="not_started"),
        sa.Column("coarse_submitted_date", sa.Date, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_voter_participation_voter_election", "voter_participation", ["voter_id", "election_id"], unique=True)
    op.create_index("ix_voter_participation_election_state", "voter_participation", ["election_id", "state"])
    op.create_index("ix_voter_participation_election_date", "voter_participation", ["election_id", "coarse_submitted_date"])
    # Partial unique index for submitted state (one final ballot per voter)
    op.execute("""
        CREATE UNIQUE INDEX uq_participation_submitted
        ON voter_participation (voter_id, election_id)
        WHERE state = 'submitted'
    """)

    # ========================================================================
    # ballots (NO voter_id, NO FK to voter_participation)
    # ========================================================================
    op.create_table(
        "ballots",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("weight", sa.Integer, nullable=False),
        sa.Column("receipt_hash", sa.String(64), nullable=False),
        sa.Column("submitted_date", sa.Date, nullable=False),
        sa.Column("idempotency_key", sa.String(64), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_ballots_election_id", "ballots", ["election_id"])
    op.create_index("ix_ballots_election_date", "ballots", ["election_id", "submitted_date"])
    op.create_index("ix_ballots_election_receipt", "ballots", ["election_id", "receipt_hash"])
    op.create_index("ix_ballots_idempotency", "ballots", ["idempotency_key"], unique=True)

    # ========================================================================
    # ballot_selections
    # ========================================================================
    op.create_table(
        "ballot_selections",
        sa.Column("ballot_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("ballots.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("candidates.id", ondelete="CASCADE"), primary_key=True),
    )

    # ========================================================================
    # otp_challenges
    # ========================================================================
    op.create_table(
        "otp_challenges",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("voter_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("voters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code_hash", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer, nullable=False, server_default="3"),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ip", sa.String(45), nullable=True),
        sa.Column("user_agent", sa.String(500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_otp_challenges_voter_id", "otp_challenges", ["voter_id"])
    op.create_index("ix_otp_challenges_expires", "otp_challenges", ["expires_at"])
    op.create_index("ix_otp_voter_expires", "otp_challenges", ["voter_id", "expires_at"])

    # ========================================================================
    # voter_sessions
    # ========================================================================
    op.create_table(
        "voter_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("voter_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("voters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("session_token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("device_fingerprint", sa.String(500), nullable=True),
        sa.Column("csrf_token", sa.String(64), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_reason", sa.String(255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_voter_sessions_voter_election", "voter_sessions", ["voter_id", "election_id"])
    op.create_index("ix_voter_sessions_token", "voter_sessions", ["session_token_hash"], unique=True)

    # ========================================================================
    # draft_selections
    # ========================================================================
    op.create_table(
        "draft_selections",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("voter_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("voters.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("candidate_ids", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_draft_selections_voter_id", "draft_selections", ["voter_id"], unique=True)
    op.create_index("ix_draft_selections_election_id", "draft_selections", ["election_id"])
    op.create_index("ix_draft_voter_election", "draft_selections", ["voter_id", "election_id"])

    # ========================================================================
    # audit_log (hash-chained)
    # ========================================================================
    op.create_table(
        "audit_log",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="SET NULL"), nullable=True),
        sa.Column("actor_type", sa.String(50), nullable=False),
        sa.Column("actor_id", sa.String(100), nullable=True),
        sa.Column("event_type", sa.String(100), nullable=False),
        sa.Column("payload_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("prev_hash", sa.String(64), nullable=False),
        sa.Column("hash", sa.String(64), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_audit_log_election_created", "audit_log", ["election_id", "created_at"])
    op.create_index("ix_audit_log_actor", "audit_log", ["actor_type", "actor_id"])
    op.create_index("ix_audit_log_hash", "audit_log", ["hash"], unique=True)

    # ========================================================================
    # import_jobs
    # ========================================================================
    op.create_table(
        "import_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("file_hash", sa.String(64), nullable=False),
        sa.Column("original_filename", sa.String(255), nullable=False),
        sa.Column("file_size", sa.Integer, nullable=False),
        sa.Column("total_rows", sa.Integer, nullable=False, server_default="0"),
        sa.Column("valid_rows", sa.Integer, nullable=False, server_default="0"),
        sa.Column("invalid_rows", sa.Integer, nullable=False, server_default="0"),
        sa.Column("column_mapping_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("validation_report_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("status", sa.String(50), nullable=False, server_default="pending"),
        sa.Column("committed_by", sa.String(100), nullable=True),
        sa.Column("committed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_import_jobs_election_id", "import_jobs", ["election_id"])
    op.create_index("ix_import_jobs_status", "import_jobs", ["status"])
    op.create_index("ix_import_election_status", "import_jobs", ["election_id", "status"])

    # ========================================================================
    # outbox_events
    # ========================================================================
    op.create_table(
        "outbox_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="SET NULL"), nullable=True),
        sa.Column("event_type", sa.String(100), nullable=False),
        sa.Column("payload_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("seq_num", sa.Integer, nullable=False, server_default="0"),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("publish_attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("last_error", sa.String(500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_outbox_election_seq", "outbox_events", ["election_id", "seq_num"], unique=True)
    op.create_index("ix_outbox_unpublished", "outbox_events", ["published_at", "created_at"], postgresql_where=sa.text("published_at IS NULL"))

    # ========================================================================
    # display_tokens
    # ========================================================================
    op.create_table(
        "display_tokens",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("label", sa.String(100), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_by", sa.String(100), nullable=True),
        sa.Column("revoked_reason", sa.String(255), nullable=True),
        sa.Column("created_by", sa.String(100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_display_tokens_election_id", "display_tokens", ["election_id"])
    op.create_index("ix_display_tokens_token_hash", "display_tokens", ["token_hash"], unique=True)
    op.execute("""
        CREATE INDEX ix_display_token_election_active
        ON display_tokens (election_id, revoked_at)
        WHERE revoked_at IS NULL
    """)

    # ========================================================================
    # score_snapshots
    # ========================================================================
    op.create_table(
        "score_snapshots",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("election_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("elections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("score", sa.Integer, nullable=False),
        sa.Column("bucket_ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_score_snapshots_election_id", "score_snapshots", ["election_id"])
    op.create_index("ix_score_snapshots_candidate_id", "score_snapshots", ["candidate_id"])
    op.create_index("ix_score_snapshots_election_bucket", "score_snapshots", ["election_id", "bucket_ts"])
    op.execute("""
        CREATE UNIQUE INDEX uq_score_snapshot_election_candidate_bucket
        ON score_snapshots (election_id, candidate_id, bucket_ts)
    """)


def downgrade() -> None:
    # Drop in reverse order
    op.drop_table("score_snapshots")
    op.drop_table("display_tokens")
    op.drop_table("outbox_events")
    op.drop_table("import_jobs")
    op.drop_table("audit_log")
    op.drop_table("draft_selections")
    op.drop_table("voter_sessions")
    op.drop_table("otp_challenges")
    op.drop_table("ballot_selections")
    op.drop_table("ballots")
    op.drop_table("voter_participation")
    op.drop_table("voters")
    op.drop_table("candidates")
    op.drop_table("elections")
    op.drop_table("admin_sessions")
    op.drop_table("admin_users")
    op.drop_table("organizations")