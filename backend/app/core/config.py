# HiShot Tally — Configuration
# All settings loaded from environment variables with validation

from functools import lru_cache
from typing import Literal
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # -------------------------------------------------------------------------
    # Application
    # -------------------------------------------------------------------------
    app_name: str = "HiShot Tally"
    app_env: Literal["development", "staging", "production"] = "development"
    app_debug: bool = False
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    app_workers: int = 2
    # Comma-separated browser origins allowed to call the API with credentials.
    # In production behind Caddy the apps and API are same-origin, so this can
    # be a single origin (or empty when same-origin only).
    cors_origins: str = (
        "http://localhost:5173,http://localhost:5174,http://localhost:5175,"
        "http://localhost,http://127.0.0.1,http://127.0.0.1:5173,"
        "http://127.0.0.1:5174,http://127.0.0.1:5175"
    )

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    # -------------------------------------------------------------------------
    # Security
    # -------------------------------------------------------------------------
    secret_key: str
    csrf_secret_key: str

    session_cookie_name: str = "hishot_session"
    session_cookie_secure: bool = False
    session_cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    session_cookie_httponly: bool = True
    session_cookie_domain: str | None = None
    session_max_age: int = 14400  # 4 hours
    session_idle_timeout: int = 1800  # 30 minutes

    # -------------------------------------------------------------------------
    # Database
    # -------------------------------------------------------------------------
    postgres_host: str = "db"
    postgres_port: int = 5432
    postgres_db: str = "hishot_tally"
    postgres_user: str = "hishot"
    postgres_password: str

    database_url: str | None = None

    db_pool_size: int = 20
    db_max_overflow: int = 10
    db_pool_timeout: int = 30
    db_pool_recycle: int = 3600

    @property
    def db_url(self) -> str:
        if self.database_url:
            return self.database_url
        return (
            f"postgresql+asyncpg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    # -------------------------------------------------------------------------
    # Redis
    # -------------------------------------------------------------------------
    redis_host: str = "redis"
    redis_port: int = 6379
    redis_password: str = ""
    redis_db: int = 0
    redis_url: str | None = None
    redis_max_connections: int = 50

    @property
    def redis_url_resolved(self) -> str:
        if self.redis_url:
            return self.redis_url
        auth = f":{self.redis_password}@" if self.redis_password else ""
        return f"redis://{auth}{self.redis_host}:{self.redis_port}/{self.redis_db}"

    # -------------------------------------------------------------------------
    # Caddy
    # -------------------------------------------------------------------------
    caddy_email: str = "admin@example.com"
    caddy_domain: str = "localhost"
    caddy_admin_port: int = 2019

    # -------------------------------------------------------------------------
    # SMS Provider
    # -------------------------------------------------------------------------
    sms_provider: Literal["mock", "kavenegar", "melipayamak", "custom"] = "mock"
    mock_sms_print_to_logs: bool = True
    # Escape hatch for local production-mode smoke tests only. Real public
    # deployments must use a real provider so OTPs actually reach voters.
    allow_mock_sms_in_production: bool = False

    kavenegar_api_key: str = ""
    kavenegar_sender: str = ""

    melipayamak_username: str = ""
    melipayamak_password: str = ""
    melipayamak_sender: str = ""

    sms_provider_rate_limit: int = 100
    sms_queue_max_retries: int = 3
    sms_queue_retry_delay: int = 60

    # -------------------------------------------------------------------------
    # OTP Settings
    # -------------------------------------------------------------------------
    otp_code_length: int = 6
    otp_expiry_minutes: int = 3
    otp_resend_cooldown_seconds: int = 60
    otp_max_attempts: int = 3
    otp_rate_limit_per_mobile: int = 5  # per hour
    otp_rate_limit_per_ip: int = 100  # per hour

    # -------------------------------------------------------------------------
    # Election Defaults
    # -------------------------------------------------------------------------
    default_max_selections: int = 5
    default_winners_count: int = 5
    default_tiebreak_rule: Literal["voters_count_then_lottery", "lottery_only"] = "voters_count_then_lottery"

    # -------------------------------------------------------------------------
    # Realtime / Batching
    # -------------------------------------------------------------------------
    realtime_batch_window_seconds: int = 30
    realtime_batch_min_ballots: int = 5
    realtime_batch_jitter_seconds: int = 5
    realtime_ws_heartbeat_seconds: int = 30
    realtime_max_connections_per_election: int = 500

    # -------------------------------------------------------------------------
    # Rate Limiting
    # -------------------------------------------------------------------------
    rate_limit_per_ip: int = 5000  # per minute (high for hall NAT)
    rate_limit_per_session: int = 100  # per minute
    rate_limit_login_per_ip: int = 20  # per minute
    rate_limit_login_per_mobile: int = 5  # per hour

    # -------------------------------------------------------------------------
    # File Uploads
    # -------------------------------------------------------------------------
    max_upload_size_mb: int = 10
    allowed_image_types: str = "image/jpeg,image/png,image/webp"
    allowed_excel_types: str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
    max_excel_rows: int = 5000

    # -------------------------------------------------------------------------
    # Monitoring & Logging
    # -------------------------------------------------------------------------
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    log_format: Literal["json", "console"] = "json"
    metrics_enabled: bool = True
    metrics_port: int = 9090

    # -------------------------------------------------------------------------
    # Backup
    # -------------------------------------------------------------------------
    backup_schedule: str = "0 2 * * *"
    backup_retention_days: int = 30
    backup_encryption_key: str = ""

    # -------------------------------------------------------------------------
    # Data Retention
    # -------------------------------------------------------------------------
    retention_voter_pii_days: int = 90
    retention_ballots_days: int = 1825
    retention_audit_log_days: int = 1825
    retention_otp_data_days: int = 7

    # -------------------------------------------------------------------------
    # Validators
    # -------------------------------------------------------------------------
    @field_validator("secret_key", "csrf_secret_key")
    @classmethod
    def validate_secrets(cls, v: str, info) -> str:
        if info.data.get("app_env") == "production" and any(
            marker in v.lower() for marker in ("changeme", "replace-with", "dev-secret", "dev-csrf")
        ):
            raise ValueError(f"{info.field_name} must be changed in production")
        if len(v) < 32:
            raise ValueError(f"{info.field_name} must be at least 32 characters")
        return v

    @field_validator("postgres_password")
    @classmethod
    def validate_db_password(cls, v: str, info) -> str:
        if info.data.get("app_env") == "production" and any(
            marker in v.lower() for marker in ("changeme", "replace-with")
        ):
            raise ValueError("postgres_password must be changed in production")
        return v

    @model_validator(mode="after")
    def validate_production_safety(self) -> "Settings":
        if self.app_env == "production":
            if self.sms_provider == "mock" and not self.allow_mock_sms_in_production:
                raise ValueError(
                    "SMS_PROVIDER=mock is not allowed with APP_ENV=production; "
                    "configure kavenegar/melipayamak (or set "
                    "ALLOW_MOCK_SMS_IN_PRODUCTION=true for a local smoke test only)."
                )
            if self.app_debug:
                raise ValueError("APP_DEBUG must be false in production")
            if not self.session_cookie_secure:
                raise ValueError("SESSION_COOKIE_SECURE must be true in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()