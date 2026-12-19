# HiShot Tally — Security Utilities
# Password hashing, session management, CSRF, token generation

import hashlib
import hmac
import secrets
import time
from dataclasses import dataclass
from typing import Literal

from passlib.context import CryptContext
from pydantic import BaseModel

from app.core.config import settings


# ---------------------------------------------------------------------------
# Password Hashing (Argon2id)
# ---------------------------------------------------------------------------
pwd_context = CryptContext(
    schemes=["argon2"],
    default="argon2",
    argon2__memory_cost=65536,      # 64 MB
    argon2__time_cost=3,            # 3 iterations
    argon2__parallelism=4,          # 4 threads
    argon2__hash_len=32,
    argon2__salt_size=16,
)


def hash_password(password: str) -> str:
    """Hash a password using Argon2id."""
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against its hash."""
    return pwd_context.verify(plain_password, hashed_password)


# ---------------------------------------------------------------------------
# Token Generation
# ---------------------------------------------------------------------------
def generate_token(length: int = 32, alphabet: str = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") -> str:
    """Generate a cryptographically secure random token."""
    return "".join(secrets.choice(alphabet) for _ in range(length))


def generate_otp_code(length: int = 6) -> str:
    """Generate a numeric OTP code."""
    return "".join(str(secrets.randbelow(10)) for _ in range(length))


def generate_receipt_code() -> str:
    """Generate a human-readable receipt code (format: XXX-XXX-XXX)."""
    chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # No ambiguous chars
    parts = ["".join(secrets.choice(chars) for _ in range(3)) for _ in range(3)]
    return "-".join(parts)


def hash_receipt_code(code: str) -> str:
    """Hash a receipt code for storage (SHA-256)."""
    return hashlib.sha256(code.encode()).hexdigest()


def verify_receipt_code(code: str, hashed: str) -> bool:
    """Verify a receipt code against its hash (constant-time)."""
    return hmac.compare_digest(hash_receipt_code(code), hashed)


def generate_idempotency_key() -> str:
    """Generate an idempotency key for final ballot submission."""
    return f"idem_{generate_token(24)}"


def generate_display_token() -> tuple[str, str]:
    """Generate a display token and its hash for storage.
    Returns: (plain_token, token_hash)
    """
    plain = f"disp_{generate_token(32)}"
    hashed = hashlib.sha256(plain.encode()).hexdigest()
    return plain, hashed


# ---------------------------------------------------------------------------
# Session Management (Server-side, Redis-backed)
# ---------------------------------------------------------------------------
@dataclass
class SessionData:
    """Session data stored in Redis."""
    user_id: str
    user_type: Literal["voter", "admin"]
    election_id: str | None = None
    voter_id: str | None = None
    device_fingerprint: str | None = None
    created_at: float = 0
    last_seen: float = 0
    csrf_token: str = ""

    def to_dict(self) -> dict:
        return {
            "user_id": self.user_id,
            "user_type": self.user_type,
            "election_id": self.election_id,
            "voter_id": self.voter_id,
            "device_fingerprint": self.device_fingerprint,
            "created_at": self.created_at,
            "last_seen": self.last_seen,
            "csrf_token": self.csrf_token,
        }

    @classmethod
    def from_dict(cls, data: dict) -> "SessionData":
        return cls(**data)


SESSION_TTL = settings.session_max_age  # 4 hours
SESSION_IDLE_TTL = settings.session_idle_timeout  # 30 minutes


# ---------------------------------------------------------------------------
# CSRF Protection (Double-submit cookie pattern)
# ---------------------------------------------------------------------------
def generate_csrf_token() -> str:
    """Generate a CSRF token."""
    return generate_token(32)


def verify_csrf_token(cookie_token: str, header_token: str) -> bool:
    """Verify CSRF token (constant-time comparison)."""
    return hmac.compare_digest(cookie_token, header_token)


# ---------------------------------------------------------------------------
# Rate Limiting Keys
# ---------------------------------------------------------------------------
class RateLimitKey(BaseModel):
    """Structured rate limit key components."""
    prefix: str
    identifier: str
    window: str  # e.g., "minute", "hour", "day"

    def to_redis_key(self) -> str:
        return f"ratelimit:{self.prefix}:{self.identifier}:{self.window}"


def get_client_ip(request_headers: dict, forwarded_for: str | None = None) -> str:
    """Extract client IP from headers (handles proxies)."""
    # Check X-Forwarded-For first (Caddy sets this)
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()

    xff = request_headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()

    x_real_ip = request_headers.get("x-real-ip")
    if x_real_ip:
        return x_real_ip

    return "unknown"


# ---------------------------------------------------------------------------
# Time Utilities
# ---------------------------------------------------------------------------
def current_timestamp() -> int:
    """Current Unix timestamp."""
    return int(time.time())


def current_date_tehran() -> str:
    """Current date in Asia/Tehran timezone (YYYY-MM-DD)."""
    import pendulum
    return pendulum.now("Asia/Tehran").date().isoformat()


# ---------------------------------------------------------------------------
# Phone Normalization (Iran)
# ---------------------------------------------------------------------------
def normalize_iranian_mobile(phone: str) -> str | None:
    """
    Normalize Iranian mobile number to canonical form: 09XXXXXXXXX
    Accepts: 09XXXXXXXXX, +989XXXXXXXXX, 00989XXXXXXXXX, 9XXXXXXXXX
    Strips spaces, dashes, zero-width chars, Persian/Arabic digits.
    Returns None if invalid.
    """
    if not phone:
        return None

    # Convert Persian/Arabic digits to ASCII
    persian_digits = "۰۱۲۳۴۵۶۷۸۹"
    arabic_digits = "٠١٢٣٤٥٦٧٨٩"
    ascii_digits = "0123456789"
    trans_table = str.maketrans(persian_digits + arabic_digits, ascii_digits * 2)

    cleaned = phone.translate(trans_table)
    cleaned = "".join(c for c in cleaned if c.isdigit() or c in "+- ")

    # Remove spaces, dashes
    cleaned = cleaned.replace(" ", "").replace("-", "")

    # Handle prefixes
    if cleaned.startswith("+98"):
        cleaned = "0" + cleaned[3:]
    elif cleaned.startswith("0098"):
        cleaned = "0" + cleaned[4:]
    elif cleaned.startswith("98") and len(cleaned) == 12:
        cleaned = "0" + cleaned[2:]

    # Must be 11 digits starting with 09
    if len(cleaned) == 11 and cleaned.startswith("09") and cleaned[2] in "0123456789":
        return cleaned

    # Also accept 10 digits starting with 9 (add leading 0)
    if len(cleaned) == 10 and cleaned.startswith("9") and cleaned[1] in "0123456789":
        return "0" + cleaned

    return None


def format_mobile_for_display(phone: str) -> str:
    """Format mobile for display: 09XX XXX XXXX"""
    if len(phone) == 11 and phone.startswith("09"):
        return f"{phone[:4]} {phone[4:7]} {phone[7:]}"
    return phone