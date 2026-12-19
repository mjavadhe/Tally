# HiShot Tally — Voter Authentication API

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
import sqlalchemy as sa

from app.core.config import settings
from app.core.database import get_session
from app.core.security import (
    generate_otp_code,
    generate_receipt_code,
    generate_token,
    hash_receipt_code,
    normalize_iranian_mobile,
    verify_receipt_code,
    format_mobile_for_display,
)
from app.models.candidate import Candidate
from app.models.draft import DraftSelection
from app.models.election import Election, ElectionState
from app.models.otp import OTPChallenge
from app.models.voter import Voter, VoterStatus
from app.models.voter_participation import VoterParticipation, ParticipationState
from app.models.session import VoterSession
from app.services.sms import send_otp_sms
from app.services.realtime import publish_voter_participation_update
from app.api.v1.dependencies import get_election_by_slug, check_election_votable, create_voter_session

router = APIRouter()


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class PhoneRequest(BaseModel):
    phone: str = Field(..., description="Mobile number in any format")


class OTPVerifyRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=6, description="6-digit OTP code")


class BackupCodeRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=6, description="Admin-issued backup code")


class OTPResponse(BaseModel):
    message: str
    resend_cooldown: int
    # Only populated in development with the mock SMS provider, for local testing.
    dev_code: str | None = None


class SessionResponse(BaseModel):
    message: str
    voter_name: str
    has_draft: bool
    already_voted: bool


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@router.get("/status", response_model=dict)
async def election_status(
    request: Request,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Public election status (used by the landing / waiting / voter pages).

    Public fields are always returned. When the request also carries a valid
    voter session for this election, an extra ``voter_participation`` block is
    included so the UI can restore the logged-in state after a reload.
    """
    from app.core.security import current_date_tehran

    candidates_count = (
        await session.execute(
            select(sa.func.count(Candidate.id)).where(Candidate.election_id == election.id)
        )
    ).scalar() or 0
    voters_count = (
        await session.execute(
            select(sa.func.count(Voter.id)).where(Voter.election_id == election.id)
        )
    ).scalar() or 0
    total_voted = (
        await session.execute(
            select(sa.func.count(VoterParticipation.id)).where(
                VoterParticipation.election_id == election.id,
                VoterParticipation.state == ParticipationState.SUBMITTED,
            )
        )
    ).scalar() or 0

    voter_participation = None
    session_token = request.cookies.get(settings.session_cookie_name)
    if session_token:
        session_token_hash = hash_receipt_code(session_token)
        row = (
            await session.execute(
                select(VoterSession, Voter)
                .join(Voter, VoterSession.voter_id == Voter.id)
                .where(
                    VoterSession.session_token_hash == session_token_hash,
                    VoterSession.revoked_at.is_(None),
                    VoterSession.election_id == election.id,
                )
            )
        ).first()
        if row:
            _, voter = row
            participation = (
                await session.execute(
                    select(VoterParticipation).where(
                        VoterParticipation.voter_id == voter.id,
                        VoterParticipation.election_id == election.id,
                    )
                )
            ).scalar_one_or_none()
            draft = (
                await session.execute(
                    select(DraftSelection).where(DraftSelection.voter_id == voter.id)
                )
            ).scalar_one_or_none()
            voter_participation = {
                "state": participation.state.value if participation else ParticipationState.NOT_STARTED.value,
                "has_draft": draft is not None,
                "draft_candidate_count": len(draft.candidate_ids) if draft else 0,
                "already_voted": bool(participation and participation.state == ParticipationState.SUBMITTED),
                "submitted_date": (
                    participation.coarse_submitted_date.isoformat()
                    if participation and participation.coarse_submitted_date
                    else None
                ),
            }

    return {
        "election_id": str(election.id),
        "title": election.title,
        "state": election.state.value,
        "max_selections": election.max_selections,
        "winners_count": election.winners_count,
        "candidates_count": candidates_count,
        "voters_count": voters_count,
        "welcome_message": election.welcome_message,
        "description": election.description,
        "total_voted": total_voted,
        "total_voters": voters_count,
        "show_live_results": bool(election.settings_json.get("show_live_results", True)),
        "scheduled_open_at": election.scheduled_open_at.isoformat() if election.scheduled_open_at else None,
        "scheduled_close_at": election.scheduled_close_at.isoformat() if election.scheduled_close_at else None,
        "current_date_tehran": current_date_tehran(),
        "voter_participation": voter_participation,
    }


@router.post("/auth/request-otp", response_model=OTPResponse)
async def request_otp(
    request: Request,
    phone_req: PhoneRequest,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Request OTP for voter login."""
    check_election_votable(election)

    # Normalize phone
    mobile = normalize_iranian_mobile(phone_req.phone)
    if not mobile:
        raise HTTPException(status_code=400, detail={"code": "INVALID_PHONE", "message": "فرمت شماره موبایل صحیح نیست"})

    # Find voter (neutral message to prevent enumeration)
    result = await session.execute(
        select(Voter).where(
            Voter.election_id == election.id,
            Voter.mobile_normalized == mobile,
        )
    )
    voter = result.scalar_one_or_none()

    # Rate limiting per mobile (handled by SMS service)
    # Rate limiting per IP (handled by middleware)

    if voter and voter.status == VoterStatus.ACTIVE:
        # Generate OTP
        otp_code = generate_otp_code(settings.otp_code_length)
        code_hash = hash_receipt_code(otp_code)

        # Create OTP challenge
        otp_challenge = OTPChallenge(
            voter_id=voter.id,
            code_hash=code_hash,
            expires_at=sa.func.now() + sa.text(f"INTERVAL '{settings.otp_expiry_minutes} minutes'"),
            max_attempts=settings.otp_max_attempts,
            ip=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
        )
        session.add(otp_challenge)

        # Send SMS (async via queue)
        await send_otp_sms(mobile, otp_code, election.title)

        # In dev mode with mock provider, log the code
        if settings.sms_provider == "mock" and settings.mock_sms_print_to_logs:
            import structlog
            logger = structlog.get_logger()
            logger.info("dev_otp_code", mobile=mobile, code=otp_code, election_id=str(election.id))

        await session.commit()

        # Local development helper: mock SMS means the tester cannot read a
        # real phone, so expose the code in the response in development only.
        dev_code = None
        if settings.app_env == "development" and settings.sms_provider == "mock":
            dev_code = otp_code

        return OTPResponse(
            message="کد تایید ارسال شد",
            resend_cooldown=settings.otp_resend_cooldown_seconds,
            dev_code=dev_code,
        )

    # Neutral response for non-existent or blocked voters
    return OTPResponse(
        message="اگر این شماره در لیست رأی‌دهندگان باشد، کد تایید ارسال می‌شود",
        resend_cooldown=settings.otp_resend_cooldown_seconds,
    )


@router.post("/auth/verify-otp", response_model=SessionResponse)
async def verify_otp(
    request: Request,
    otp_req: OTPVerifyRequest,
    response: Response,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Verify OTP and create session."""
    check_election_votable(election)

    # We don't know the voter yet — need to find by checking all active OTP challenges
    # This prevents enumeration via timing
    result = await session.execute(
        select(OTPChallenge, Voter)
        .join(Voter, OTPChallenge.voter_id == Voter.id)
        .where(
            Voter.election_id == election.id,
            OTPChallenge.consumed_at.is_(None),
            OTPChallenge.expires_at > sa.func.now(),
        )
    )

    voter = None
    otp_challenge = None

    for challenge, v in result:
        if challenge.attempts >= challenge.max_attempts:
            continue
        if verify_receipt_code(otp_req.code, challenge.code_hash):
            voter = v
            otp_challenge = challenge
            break

    if not voter or not otp_challenge:
        # Increment attempts on all active challenges for this election (or just log)
        raise HTTPException(status_code=400, detail={"code": "INVALID_OTP", "message": "کد وارد شده نادرست است"})

    # Mark OTP as consumed
    otp_challenge.consumed_at = sa.func.now()
    otp_challenge.attempts += 1

    # Create session (newest wins)
    device_fp = request.headers.get("x-device-fingerprint")
    session_token, csrf_token = await create_voter_session(voter, election, device_fp, session)

    # Update participation state to LOGGED_IN
    participation = await session.execute(
        select(VoterParticipation).where(
            VoterParticipation.voter_id == voter.id,
            VoterParticipation.election_id == election.id,
        )
    )
    participation = participation.scalar_one_or_none()
    if participation and participation.state == ParticipationState.NOT_STARTED:
        participation.state = ParticipationState.LOGGED_IN
        participation.updated_at = sa.func.now()

    # Check for existing draft
    from app.models.draft import DraftSelection
    draft_result = await session.execute(
        select(DraftSelection).where(DraftSelection.voter_id == voter.id)
    )
    has_draft = draft_result.scalar_one_or_none() is not None

    # Check if already voted
    voted_result = await session.execute(
        select(VoterParticipation).where(
            VoterParticipation.voter_id == voter.id,
            VoterParticipation.election_id == election.id,
            VoterParticipation.state == ParticipationState.SUBMITTED,
        )
    )
    already_voted = voted_result.scalar_one_or_none() is not None

    await session.commit()

    # Set cookies on the injected response so FastAPI actually sends them
    response.set_cookie(
        key=settings.session_cookie_name,
        value=session_token,
        max_age=settings.session_max_age,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        domain=settings.session_cookie_domain,
        path="/",
    )
    response.set_cookie(
        key="csrf_token",
        value=csrf_token,
        max_age=settings.session_max_age,
        httponly=False,  # JavaScript needs to read for double-submit
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        domain=settings.session_cookie_domain,
        path="/",
    )

    return SessionResponse(
        message="ورود موفق",
        voter_name=voter.display_name,
        has_draft=has_draft,
        already_voted=already_voted,
    )


@router.post("/auth/logout")
async def logout_voter(
    request: Request,
    response: Response,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Revoke the current voter session and clear the session cookies.

    Idempotent: calling it without a valid session still clears cookies and
    returns success so the UI can always finish logging out.
    """
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        token_hash = hash_receipt_code(token)
        result = await session.execute(
            select(VoterSession).where(
                VoterSession.session_token_hash == token_hash,
                VoterSession.election_id == election.id,
                VoterSession.revoked_at.is_(None),
            )
        )
        for voter_session in result.scalars():
            voter_session.revoked_at = sa.func.now()
            voter_session.revoked_reason = "logout"
        await session.commit()

    cookie_kwargs = {
        "path": "/",
        "domain": settings.session_cookie_domain,
        "secure": settings.session_cookie_secure,
        "samesite": settings.session_cookie_samesite,
    }
    response.delete_cookie(key=settings.session_cookie_name, httponly=True, **cookie_kwargs)
    response.delete_cookie(key="csrf_token", httponly=False, **cookie_kwargs)
    return {"message": "خروج موفق"}


@router.post("/auth/backup-code", response_model=SessionResponse)
async def verify_backup_code(
    request: Request,
    backup_req: BackupCodeRequest,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Verify admin-issued backup code (not implemented yet)."""
    check_election_votable(election)

    # Backup codes are not part of the current voter journey. They need a
    # dedicated hashed storage table; participation never stored receipt hashes.
    raise HTTPException(status_code=501, detail={"code": "NOT_IMPLEMENTED", "message": "ورود با کد پشتیبان هنوز پیاده‌سازی نشده است"})


@router.get("/me", response_model=dict)
async def voter_dashboard(
    request: Request,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Get voter dashboard state."""
    # Validate session
    session_token = request.cookies.get(settings.session_cookie_name)
    if not session_token:
        raise HTTPException(status_code=401, detail={"code": "NOT_AUTHENTICATED", "message": "احراز هویت نشده"})

    session_token_hash = hash_receipt_code(session_token)
    result = await session.execute(
        select(VoterSession, Voter)
        .join(Voter, VoterSession.voter_id == Voter.id)
        .where(
            VoterSession.session_token_hash == session_token_hash,
            VoterSession.revoked_at.is_(None),
            VoterSession.election_id == election.id,
        )
    )
    session_data = result.first()
    if not session_data:
        raise HTTPException(status_code=401, detail={"code": "INVALID_SESSION", "message": "نشست نامعتبر یا منقضی شده"})

    voter_session, voter = session_data

    # Check participation
    participation_result = await session.execute(
        select(VoterParticipation).where(
            VoterParticipation.voter_id == voter.id,
            VoterParticipation.election_id == election.id,
        )
    )
    participation = participation_result.scalar_one_or_none()

    # Check draft
    from app.models.draft import DraftSelection
    draft_result = await session.execute(
        select(DraftSelection).where(DraftSelection.voter_id == voter.id)
    )
    draft = draft_result.scalar_one_or_none()

    return {
        "voter_name": voter.display_name,
        "mobile": format_mobile_for_display(voter.mobile_normalized),
        "weight": voter.weight,
        "state": participation.state.value if participation else ParticipationState.NOT_STARTED.value,
        "has_draft": draft is not None,
        "draft_candidate_count": len(draft.candidate_ids) if draft else 0,
        "already_voted": participation.state == ParticipationState.SUBMITTED if participation else False,
        "submitted_date": participation.coarse_submitted_date.isoformat() if participation and participation.coarse_submitted_date else None,
        "election_state": election.state.value,
    }