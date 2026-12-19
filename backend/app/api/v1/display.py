# HiShot Tally — Display API
# Hall display endpoints (token-scoped, no voter/admin session required).
#
# NOTE: app/api/v1/__init__.py mounts this router under `/display`, so the
# router declared here must NOT repeat the `/display` prefix.

import hmac
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session
from app.core.security import hash_receipt_code
from app.models.display_token import DisplayToken
from app.models.election import Election, ElectionState
from app.services.election_state import sync_scheduled_state
from app.services.scoring import compute_scores

router = APIRouter(tags=["display"])

# Display pages treat 401 as "session expired" and redirect; an invalid or
# expired display token is always a 404 with this payload.
_INVALID_DISPLAY_TOKEN = {
    "code": "INVALID_DISPLAY_TOKEN",
    "message": "توکن نمایش نامعتبر یا منقضی شده است",
}


def _invalid_display_token() -> HTTPException:
    return HTTPException(status_code=404, detail=dict(_INVALID_DISPLAY_TOKEN))


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime) -> datetime:
    """Normalize a DB datetime to an aware UTC datetime for comparisons."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _token_matches(plain_token: str, stored_hash: str | None) -> bool:
    """Constant-time comparison of a plain display token with a stored SHA-256 hash."""
    if not stored_hash:
        return False
    return hmac.compare_digest(hash_receipt_code(plain_token), stored_hash)


async def _election_for_token(
    session: AsyncSession,
    token: str | None,
    election_slug: str | None = None,
) -> Election | None:
    """Resolve the election a plain display token belongs to, or None.

    A token is accepted when it matches:
      1. an active ``DisplayToken`` row (not revoked, not expired), or
      2. the legacy ``election.display_token_hash`` when no ``DisplayToken`` row
         exists for that token. A revoked/expired row is a hard reject, so a stale
         legacy hash can never revive a revoked token.

    When ``election_slug`` is given, the matched election must also have that slug.
    """
    plain = (token or "").strip()
    if not plain:
        return None

    token_hash = hash_receipt_code(plain)

    # 1) Current token rows — token_hash is unique/indexed, so this is a point lookup.
    row_result = await session.execute(
        select(DisplayToken).where(DisplayToken.token_hash == token_hash)
    )
    row = row_result.scalars().first()

    if row is not None:
        if not _token_matches(plain, row.token_hash):
            return None
        if row.revoked_at is not None:
            return None
        if row.expires_at is not None and _as_utc(row.expires_at) <= _utcnow():
            return None
        election = await session.get(Election, row.election_id)
        if election is None:
            return None
        if election_slug is not None and election.public_slug != election_slug:
            return None
        return election

    # 2) Legacy path: hash stored directly on the election row.
    if election_slug is not None:
        election_result = await session.execute(
            select(Election).where(Election.public_slug == election_slug)
        )
        candidates = [election_result.scalar_one_or_none()]
    else:
        elections_result = await session.execute(
            select(Election)
            .where(Election.display_token_hash.is_not(None))
            .order_by(Election.created_at)
        )
        candidates = list(elections_result.scalars().all())

    for election in candidates:
        if election is not None and _token_matches(plain, election.display_token_hash):
            return election
    return None


async def _sync_state(session: AsyncSession, election: Election) -> None:
    """Apply lazy schedule transitions (SCHEDULED→OPEN, OPEN/PAUSED→CLOSED)."""
    if await sync_scheduled_state(session, election):
        await session.commit()


@router.get("/health")
async def display_health() -> dict[str, str]:
    """Display health check."""
    return {"status": "ok", "message": "Display API"}


@router.get("/resolve")
async def resolve_display_token(
    token: str | None = Query(
        default=None,
        description="Plain display token, passed as a query parameter only",
    ),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """Validate a display token and return the election it grants access to."""
    election = await _election_for_token(session, token)
    if election is None:
        raise _invalid_display_token()

    await _sync_state(session, election)

    return {
        "election_id": str(election.id),
        "election_slug": election.public_slug,
        "election_title": election.title,
        "state": election.state.value,
    }


@router.get("/elections/{election_slug}/results/live")
async def live_results(
    election_slug: str,
    token: str | None = Query(
        default=None,
        description="Plain display token, passed as a query parameter only",
    ),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """Live weighted results for the hall display (token must belong to this election)."""
    election = await _election_for_token(session, token, election_slug=election_slug)
    if election is None:
        raise _invalid_display_token()

    # Apply due time-based transitions before computing results.
    await _sync_state(session, election)

    scores = await compute_scores(election.id)

    winners_count = int(election.winners_count)
    results = [
        {
            "candidateId": str(candidate.candidate_id),
            "candidateName": candidate.candidate_name,
            "score": int(candidate.score),
            "voteCount": int(candidate.voter_count),
            "rank": int(candidate.rank),
            "isWinner": candidate.rank <= winners_count,
        }
        for candidate in scores.candidates
    ]

    total_voted = int(scores.total_voted)
    total_voters = int(scores.total_voters)
    participation_rate = (
        min(100.0, max(0.0, round(total_voted / total_voters * 100, 1)))
        if total_voters > 0
        else 0.0
    )

    return {
        "election": {
            "id": str(election.id),
            "title": election.title,
            "state": election.state.value,
            "maxSelections": int(election.max_selections),
            "winnersCount": winners_count,
        },
        "results": results,
        "totalVotes": total_voted,
        "totalVoters": total_voters,
        "participationRate": participation_rate,
        "lastUpdated": _utcnow().isoformat(),
        "snapshotId": (
            election.finalized_hash
            if election.state == ElectionState.FINALIZED
            else None
        ),
        "showLiveResults": bool(
            (election.settings_json or {}).get("show_live_results", True)
        ),
    }
