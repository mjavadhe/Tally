# HiShot Tally — Audit Log Service
# Append-only, hash-chained audit log helper (see docs/ADMIN_API_CONTRACT.md §1.9).
#
# Chain formula (canonical, reproducible):
#   prev_hash = hash of the most recent audit row (or 64 zeros for the first row)
#   hash = SHA-256( prev_hash | event_type | canonical_json(payload) | created_at )
# where:
#   - payload is canonical JSON: sorted keys, no whitespace, UTF-8, no ASCII escaping
#   - created_at is a UTC ISO-8601 timestamp with microsecond precision
# The audit row is inserted in the caller's session so the mutation and its audit
# entry commit atomically (a failed audit insert fails the action).

from __future__ import annotations

import hashlib
import json
from datetime import date, datetime, time, timezone
from decimal import Decimal
from enum import Enum
from typing import Any
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import AuditLog

GENESIS_HASH = "0" * 64

# Transaction-scoped advisory lock serialising appends to the hash chain so two
# concurrent writes cannot both extend the same tail.
AUDIT_CHAIN_LOCK_KEY = 0x48545348  # "HTSH"


def _jsonable(value: Any) -> Any:
    """Convert a value to JSON-safe primitives (recursively)."""
    if value is None or isinstance(value, (str, bool, int, float)):
        return value
    if isinstance(value, Enum):
        return _jsonable(value.value)
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, (date, time)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, dict):
        return {str(k): _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_jsonable(v) for v in value]
    return str(value)


def canonical_payload(payload: Any) -> str:
    """Canonical JSON representation used both for storage hashing and hashing."""
    return json.dumps(
        _jsonable(payload if payload is not None else {}),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    )


def canonical_timestamp(created_at: datetime) -> str:
    """Deterministic UTC ISO-8601 representation of a timestamp (microseconds)."""
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    return created_at.astimezone(timezone.utc).isoformat(timespec="microseconds")


def compute_audit_hash(
    *,
    prev_hash: str,
    event_type: str,
    payload: Any,
    created_at: datetime,
) -> str:
    """Compute the chain hash for an audit entry."""
    material = (
        f"{prev_hash}|{event_type}|{canonical_payload(payload)}|"
        f"{canonical_timestamp(created_at)}"
    )
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


async def log_audit_event(
    session: AsyncSession,
    *,
    election_id: UUID | None,
    actor_type: str,
    actor_id: str | None,
    event_type: str,
    payload: dict | None = None,
) -> AuditLog:
    """Insert a hash-chained audit row in the caller's session.

    The row is flushed (not committed) so the caller stays in control of the
    transaction. Any pending changes in the session are flushed first so the
    chain tail reflects every earlier audit entry in the same transaction.
    """
    # Serialise chain appends for the duration of this transaction.
    await session.execute(
        text("SELECT pg_advisory_xact_lock(:lock_key)"),
        {"lock_key": AUDIT_CHAIN_LOCK_KEY},
    )
    # Make sure earlier audit rows (and mutations) in this transaction are visible.
    await session.flush()

    prev_hash = (
        await session.execute(
            select(AuditLog.hash).order_by(AuditLog.created_at.desc()).limit(1)
        )
    ).scalar_one_or_none()
    prev_hash = prev_hash or GENESIS_HASH

    clean_payload = _jsonable(payload if payload is not None else {})
    created_at = datetime.now(timezone.utc)
    entry = AuditLog(
        election_id=election_id,
        actor_type=actor_type,
        actor_id=str(actor_id) if actor_id is not None else None,
        event_type=event_type,
        payload_json=clean_payload,
        prev_hash=prev_hash,
        hash=compute_audit_hash(
            prev_hash=prev_hash,
            event_type=event_type,
            payload=clean_payload,
            created_at=created_at,
        ),
        created_at=created_at,
    )
    session.add(entry)
    await session.flush()
    return entry
