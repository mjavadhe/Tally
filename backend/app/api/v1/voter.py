# HiShot Tally — Voter Voting Flow API

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
import sqlalchemy as sa
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from uuid import UUID

from app.core.config import settings
from app.core.database import get_session
from app.core.security import (
    generate_receipt_code,
    hash_receipt_code,
    verify_receipt_code,
)
from app.models.candidate import Candidate
from app.models.draft import DraftSelection
from app.models.election import Election, ElectionState
from app.models.voter import Voter
from app.models.voter_participation import VoterParticipation, ParticipationState
from app.models.session import VoterSession
from app.models.ballot import Ballot, BallotSelection
from app.api.v1.dependencies import (
    get_election_by_slug,
    check_election_open,
    get_voter_from_session,
    get_voter_from_session_or_submitted,
)
from app.services.realtime import publish_ballot_finalized
from app.services.scoring import compute_and_store_scores

router = APIRouter()


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class CandidateResponse(BaseModel):
    id: str
    name: str
    photo_path: str | None
    description: str | None
    display_order: int


class DraftSaveRequest(BaseModel):
    candidate_ids: list[str] = Field(..., description="List of candidate UUIDs")


class DraftResponse(BaseModel):
    candidate_ids: list[str]
    updated_at: str


class FinalizeRequest(BaseModel):
    candidate_ids: list[str] = Field(..., description="List of candidate UUIDs")
    idempotency_key: str = Field(..., description="Client-generated idempotency key")
    confirm_empty: bool = Field(False, description="Explicit confirmation for empty ballot")


class FinalizeResponse(BaseModel):
    receipt_code: str
    submitted_date: str
    message: str


class ReceiptVerifyResponse(BaseModel):
    verified: bool
    election_title: str
    submitted_date: str


class ReceiptVerifyPostRequest(BaseModel):
    receipt_code: str


class ReceiptVerifyPostResponse(BaseModel):
    verified: bool
    submitted_date: str
    selections: list[dict] = []
    total_weight: int = 0


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@router.get("/candidates", response_model=list[CandidateResponse])
async def list_candidates(
    election: Election = Depends(get_election_by_slug),  # Will be resolved by FastAPI
    session: AsyncSession = Depends(get_session),
):
    """Get candidates for this election (randomized per voter in frontend)."""
    result = await session.execute(
        select(Candidate)
        .where(Candidate.election_id == election.id)
        .order_by(Candidate.display_order)
    )
    candidates = result.scalars().all()

    return [
        CandidateResponse(
            id=str(c.id),
            name=c.name,
            photo_path=c.photo_path,
            description=c.description,
            display_order=c.display_order,
        )
        for c in candidates
    ]


@router.get("/draft", response_model=DraftResponse)
async def get_draft(
    voter: Voter = Depends(get_voter_from_session),
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Get voter's draft selections."""
    check_election_open(election)

    result = await session.execute(
        select(DraftSelection).where(DraftSelection.voter_id == voter.id)
    )
    draft = result.scalar_one_or_none()

    if not draft:
        return DraftResponse(candidate_ids=[], updated_at="")

    return DraftResponse(
        candidate_ids=[str(cid) for cid in draft.candidate_ids],
        updated_at=draft.updated_at.isoformat(),
    )


@router.post("/draft", response_model=DraftResponse)
async def save_draft(
    request: Request,
    draft_req: DraftSaveRequest,
    voter: Voter = Depends(get_voter_from_session),
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Save draft selections (idempotent)."""
    check_election_open(election)

    # Validate candidate IDs belong to this election
    try:
        candidate_ids = [UUID(cid) for cid in draft_req.candidate_ids]
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=400, detail={"code": "INVALID_CANDIDATES", "message": "کاندیدای نامعتبر"})
    if candidate_ids:
        result = await session.execute(
            select(Candidate.id).where(
                Candidate.election_id == election.id,
                Candidate.id.in_(candidate_ids),
            )
        )
        valid_ids = {row[0] for row in result}
        invalid = set(candidate_ids) - valid_ids
        if invalid:
            raise HTTPException(status_code=400, detail={"code": "INVALID_CANDIDATES", "message": "کاندیدای نامعتبر"})

    # Check max selections
    if len(candidate_ids) > election.max_selections:
        raise HTTPException(
            status_code=400,
            detail={"code": "MAX_SELECTIONS_EXCEEDED", "message": f"حداکثر {election.max_selections} کاندیدا قابل انتخاب است"},
        )

    # Check duplicates
    if len(set(candidate_ids)) != len(candidate_ids):
        raise HTTPException(status_code=400, detail={"code": "DUPLICATE_CANDIDATES", "message": "کاندیدای تکراری"})

    # Upsert draft
    result = await session.execute(
        select(DraftSelection).where(DraftSelection.voter_id == voter.id)
    )
    draft = result.scalar_one_or_none()

    if draft:
        draft.candidate_ids = [str(cid) for cid in candidate_ids]
        draft.updated_at = sa.func.now()
    else:
        draft = DraftSelection(
            voter_id=voter.id,
            election_id=election.id,
            candidate_ids=[str(cid) for cid in candidate_ids],
        )
        session.add(draft)

    # Update participation state
    participation_result = await session.execute(
        select(VoterParticipation).where(
            VoterParticipation.voter_id == voter.id,
            VoterParticipation.election_id == election.id,
        )
    )
    participation = participation_result.scalar_one_or_none()
    if participation and participation.state == ParticipationState.LOGGED_IN:
        participation.state = ParticipationState.DRAFT
        participation.updated_at = sa.func.now()

    await session.commit()
    await session.refresh(draft)

    return DraftResponse(
        candidate_ids=[str(cid) for cid in draft.candidate_ids],
        updated_at=draft.updated_at.isoformat(),
    )


@router.post("/ballots/finalize", response_model=FinalizeResponse)
async def finalize_ballot(
    request: Request,
    finalize_req: FinalizeRequest,
    # Also accepts a session revoked with reason "ballot_submitted" so that a
    # retry of an already-committed finalize can still get the idempotent 200
    # response below (the first call revokes the session immediately).
    voter: Voter = Depends(get_voter_from_session_or_submitted),
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Submit final ballot (transactional, idempotent)."""
    # Idempotent retry: a client retrying the same finalize request after a
    # network timeout must not be told "already voted" or create a second
    # ballot. Scope the key to this election. Check this before the open-state
    # gate: if the response was lost and the election later closed, the retry
    # should still report that the ballot was recorded.
    existing_result = await session.execute(
        select(Ballot).where(
            Ballot.election_id == election.id,
            Ballot.idempotency_key == finalize_req.idempotency_key,
        )
    )
    existing = existing_result.scalar_one_or_none()
    if existing:
        # Receipt codes are stored only as hashes, so they cannot be replayed.
        return FinalizeResponse(
            receipt_code="",
            submitted_date=existing.submitted_date.isoformat(),
            message="رأی شما قبلاً ثبت شده است",
        )

    check_election_open(election)

    # Check if already voted
    participation_result = await session.execute(
        select(VoterParticipation).where(
            VoterParticipation.voter_id == voter.id,
            VoterParticipation.election_id == election.id,
        )
    )
    participation = participation_result.scalar_one_or_none()

    if participation and participation.state == ParticipationState.SUBMITTED:
        raise HTTPException(status_code=400, detail={"code": "ALREADY_VOTED", "message": "شما قبلاً رأی نهایی داده‌اید"})

    # Validate candidate IDs
    try:
        candidate_ids = [UUID(cid) for cid in finalize_req.candidate_ids]
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=400, detail={"code": "INVALID_CANDIDATES", "message": "کاندیدای نامعتبر"})
    if candidate_ids:
        result = await session.execute(
            select(Candidate.id).where(
                Candidate.election_id == election.id,
                Candidate.id.in_(candidate_ids),
            )
        )
        valid_ids = {row[0] for row in result}
        invalid = set(candidate_ids) - valid_ids
        if invalid:
            raise HTTPException(status_code=400, detail={"code": "INVALID_CANDIDATES", "message": "کاندیدای نامعتبر"})

    # Check max selections
    if len(candidate_ids) > election.max_selections:
        raise HTTPException(
            status_code=400,
            detail={"code": "MAX_SELECTIONS_EXCEEDED", "message": f"حداکثر {election.max_selections} کاندیدا قابل انتخاب است"},
        )

    # Check empty ballot
    if len(candidate_ids) == 0 and not finalize_req.confirm_empty:
        raise HTTPException(
            status_code=400,
            detail={"code": "EMPTY_BALLOT", "message": "رأی خالی مجاز نیست بدون تأیید صریح"},
        )

    # Check duplicates
    if len(set(candidate_ids)) != len(candidate_ids):
        raise HTTPException(status_code=400, detail={"code": "DUPLICATE_CANDIDATES", "message": "کاندیدای تکراری"})

    # Generate receipt code and hash
    receipt_code = generate_receipt_code()
    receipt_hash = hash_receipt_code(receipt_code)

    # Get Tehran date as a real date object (asyncpg expects datetime.date for
    # SQLAlchemy Date columns; passing an ISO string fails at flush time).
    from datetime import date
    from app.core.security import current_date_tehran
    tehran_date = date.fromisoformat(current_date_tehran())

    # Create ballot
    ballot = Ballot(
        election_id=election.id,
        weight=voter.weight,
        receipt_hash=receipt_hash,
        submitted_date=tehran_date,
        idempotency_key=finalize_req.idempotency_key,
    )
    session.add(ballot)
    await session.flush()

    # Create ballot selections
    for candidate_id in candidate_ids:
        selection = BallotSelection(ballot_id=ballot.id, candidate_id=candidate_id)
        session.add(selection)

    # Update participation
    if participation:
        participation.state = ParticipationState.SUBMITTED
        participation.weight_snapshot = voter.weight
        participation.coarse_submitted_date = tehran_date
        # Note: receipt_hash is NOT stored on participation
    else:
        participation = VoterParticipation(
            voter_id=voter.id,
            election_id=election.id,
            weight_snapshot=voter.weight,
            state=ParticipationState.SUBMITTED,
            coarse_submitted_date=tehran_date,
        )
        session.add(participation)

    # Revoke voter session
    session_result = await session.execute(
        select(VoterSession).where(
            VoterSession.voter_id == voter.id,
            VoterSession.election_id == election.id,
            VoterSession.revoked_at.is_(None),
        )
    )
    for s in session_result.scalars():
        s.revoked_at = sa.func.now()
        s.revoked_reason = "ballot_submitted"

    # Delete draft
    await session.execute(
        sa.delete(DraftSelection).where(DraftSelection.voter_id == voter.id)
    )

    await session.commit()

    # Publish realtime event (async, non-blocking)
    await publish_ballot_finalized(election.id, ballot.id, voter.weight, candidate_ids)

    # Recompute scores (async)
    await compute_and_store_scores(election.id)

    return FinalizeResponse(
        receipt_code=receipt_code,
        submitted_date=tehran_date.isoformat(),
        message="رأی شما با موفقیت ثبت شد",
    )


@router.get("/receipt/{receipt_code}", response_model=ReceiptVerifyResponse)
async def verify_receipt(
    receipt_code: str,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Public receipt verification (rate limited)."""
    from app.core.security import hash_receipt_code

    receipt_hash = hash_receipt_code(receipt_code)

    result = await session.execute(
        select(Ballot).where(
            Ballot.election_id == election.id,
            Ballot.receipt_hash == receipt_hash,
        )
    )
    ballot = result.scalar_one_or_none()

    if not ballot:
        return ReceiptVerifyResponse(
            verified=False,
            election_title="",
            submitted_date="",
        )

    return ReceiptVerifyResponse(
        verified=True,
        election_title=election.title,
        submitted_date=ballot.submitted_date.isoformat(),
    )


@router.post("/receipts/verify", response_model=ReceiptVerifyPostResponse)
async def verify_receipt_post(
    request: ReceiptVerifyPostRequest,
    election: Election = Depends(get_election_by_slug),
    session: AsyncSession = Depends(get_session),
):
    """Public receipt verification via POST (rate limited)."""
    from app.core.security import hash_receipt_code

    receipt_hash = hash_receipt_code(request.receipt_code)

    result = await session.execute(
        select(Ballot).where(
            Ballot.election_id == election.id,
            Ballot.receipt_hash == receipt_hash,
        )
    )
    ballot = result.scalar_one_or_none()

    if not ballot:
        return ReceiptVerifyPostResponse(
            verified=False,
            submitted_date="",
            selections=[],
            total_weight=0,
        )

    # Get selections with candidate names
    selections_result = await session.execute(
        select(BallotSelection, Candidate)
        .join(Candidate, BallotSelection.candidate_id == Candidate.id)
        .where(BallotSelection.ballot_id == ballot.id)
    )
    selections = []
    total_weight = 0
    for selection, candidate in selections_result:
        selections.append({
            "candidate_name": candidate.name,
            "weight": ballot.weight,
        })
        total_weight += ballot.weight

    return ReceiptVerifyPostResponse(
        verified=True,
        submitted_date=ballot.submitted_date.isoformat(),
        selections=selections,
        total_weight=total_weight,
    )