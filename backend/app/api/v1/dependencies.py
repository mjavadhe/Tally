# HiShot Tally — Shared API Dependencies

from fastapi import Cookie, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_session, create_session
from app.core.security import generate_token, hash_receipt_code
from app.models.election import Election, ElectionState
from app.models.voter import Voter, VoterStatus
from app.models.voter_participation import VoterParticipation, ParticipationState
from app.models.session import VoterSession
from app.services.election_state import sync_scheduled_state
import sqlalchemy as sa


async def get_db_session():
    """FastAPI dependency that provides a database session."""
    async with create_session() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def get_election_by_slug(
    election_slug: str,
    session: AsyncSession = Depends(get_session),
) -> Election:
    """Get election by public slug, verify it exists.

    Uses the same request-scoped session as the voter endpoints (so changes
    made in one endpoint are visible to the others) and applies due schedule
    transitions lazily.
    """
    result = await session.execute(
        select(Election).where(Election.public_slug == election_slug)
    )
    election = result.scalar_one_or_none()
    if not election:
        raise HTTPException(status_code=404, detail={"code": "ELECTION_NOT_FOUND", "message": "انتخاب یافت نشد"})

    if await sync_scheduled_state(session, election):
        await session.commit()
    return election


def check_election_votable(election: Election) -> None:
    """Check if election allows voting."""
    if election.state == ElectionState.DRAFT:
        raise HTTPException(status_code=400, detail={"code": "ELECTION_NOT_CONFIGURED", "message": "انتخاب هنوز پیکربندی نشده است"})
    if election.state == ElectionState.CONFIGURED:
        raise HTTPException(status_code=400, detail={"code": "ELECTION_NOT_OPEN", "message": "رای‌دهی هنوز آغاز نشده است"})
    if election.state == ElectionState.SCHEDULED:
        raise HTTPException(status_code=400, detail={"code": "ELECTION_SCHEDULED", "message": "رای‌دهی در زمان مشخصی آغاز می‌شود"})
    if election.state == ElectionState.PAUSED:
        raise HTTPException(status_code=400, detail={"code": "ELECTION_PAUSED", "message": "رای‌دهی موقتاً متوقف شده است"})
    if election.state == ElectionState.CLOSED:
        raise HTTPException(status_code=400, detail={"code": "ELECTION_CLOSED", "message": "دوره رای‌دهی به پایان رسیده است"})
    if election.state == ElectionState.FINALIZED:
        raise HTTPException(status_code=400, detail={"code": "ELECTION_FINALIZED", "message": "انتخاب نهایی‌سازی شده است"})


def check_election_open(election: Election) -> None:
    """Verify election is in OPEN state."""
    if election.state != ElectionState.OPEN:
        if election.state == ElectionState.PAUSED:
            raise HTTPException(status_code=400, detail={"code": "ELECTION_PAUSED", "message": "رای‌دهی موقتاً متوقف شده است"})
        elif election.state == ElectionState.CLOSED:
            raise HTTPException(status_code=400, detail={"code": "ELECTION_CLOSED", "message": "دوره رای‌دهی به پایان رسیده است"})
        elif election.state == ElectionState.FINALIZED:
            raise HTTPException(status_code=400, detail={"code": "ELECTION_FINALIZED", "message": "انتخاب نهایی‌سازی شده است"})
        else:
            raise HTTPException(status_code=400, detail={"code": "ELECTION_NOT_OPEN", "message": "رای‌دهی باز نیست"})


async def _resolve_voter_from_session(
    *,
    election: Election,
    session: AsyncSession,
    session_cookie: str | None,
    allow_submitted: bool,
) -> Voter:
    """Load the voter for a session cookie.

    ``allow_submitted`` additionally accepts sessions revoked because the
    ballot was submitted. It exists only for idempotent finalize retries: the
    first finalize revokes the session, so a retry would otherwise get 401
    instead of the idempotent 200 response. Other voter endpoints keep the
    strict active-session check.
    """
    if not session_cookie:
        raise HTTPException(status_code=401, detail={"code": "NOT_AUTHENTICATED", "message": "احراز هویت نشده"})

    session_token_hash = hash_receipt_code(session_cookie)
    revoked_condition = VoterSession.revoked_at.is_(None)
    if allow_submitted:
        revoked_condition = sa.or_(
            revoked_condition,
            VoterSession.revoked_reason == "ballot_submitted",
        )

    result = await session.execute(
        select(VoterSession, Voter)
        .join(Voter, VoterSession.voter_id == Voter.id)
        .where(
            VoterSession.session_token_hash == session_token_hash,
            revoked_condition,
            VoterSession.election_id == election.id,
        )
    )
    session_data = result.first()
    if not session_data:
        raise HTTPException(status_code=401, detail={"code": "INVALID_SESSION", "message": "نشست نامعتبر یا منقضی شده"})

    voter_session, voter = session_data

    if voter.status == VoterStatus.BLOCKED:
        raise HTTPException(status_code=403, detail={"code": "VOTER_BLOCKED", "message": "حساب شما مسدود شده است"})

    # Update last seen
    voter_session.last_seen_at = sa.func.now()

    return voter


async def get_voter_from_session(
    request: Request,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
    session_cookie: str | None = Cookie(None, alias="hishot_session"),
) -> Voter:
    """Extract and validate the voter from an active session cookie."""
    return await _resolve_voter_from_session(
        election=election,
        session=session,
        session_cookie=session_cookie,
        allow_submitted=False,
    )


async def get_voter_from_session_or_submitted(
    request: Request,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
    session_cookie: str | None = Cookie(None, alias="hishot_session"),
) -> Voter:
    """Like ``get_voter_from_session`` but also accepts a session revoked with
    ``ballot_submitted`` (used by finalize for idempotent retries)."""
    return await _resolve_voter_from_session(
        election=election,
        session=session,
        session_cookie=session_cookie,
        allow_submitted=True,
    )


async def create_voter_session(
    voter: Voter,
    election: Election,
    device_fingerprint: str | None,
    session: AsyncSession,
) -> tuple[str, str]:
    """Create a new voter session, revoking any existing session for this voter."""
    # Revoke existing sessions for this voter in this election
    existing = await session.execute(
        select(VoterSession).where(
            VoterSession.voter_id == voter.id,
            VoterSession.election_id == election.id,
            VoterSession.revoked_at.is_(None),
        )
    )
    for s in existing.scalars():
        s.revoked_at = sa.func.now()
        s.revoked_reason = "new_session"

    # Create new session
    session_token = generate_token(32)
    session_token_hash = hash_receipt_code(session_token)  # Reuse SHA-256
    csrf_token = generate_token(32)

    voter_session = VoterSession(
        voter_id=voter.id,
        election_id=election.id,
        session_token_hash=session_token_hash,
        device_fingerprint=device_fingerprint,
        csrf_token=csrf_token,
    )
    session.add(voter_session)
    await session.flush()

    return session_token, csrf_token