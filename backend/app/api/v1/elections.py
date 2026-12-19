# HiShot Tally — Public Election Listing API

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session
from app.models.election import Election

router = APIRouter()


class PublicElectionResponse(BaseModel):
    """Public-safe election fields for the voter landing page."""

    slug: str
    title: str
    state: str
    scheduled_open_at: str | None = None
    scheduled_close_at: str | None = None


@router.get("/elections", response_model=list[PublicElectionResponse])
async def list_public_elections(
    session: AsyncSession = Depends(get_session),
):
    """List elections so /voter/ can route to the right election."""
    result = await session.execute(
        select(Election).order_by(Election.created_at.desc())
    )
    elections = result.scalars().all()

    return [
        PublicElectionResponse(
            slug=election.public_slug,
            title=election.title,
            state=election.state.value,
            scheduled_open_at=(
                election.scheduled_open_at.isoformat()
                if election.scheduled_open_at
                else None
            ),
            scheduled_close_at=(
                election.scheduled_close_at.isoformat()
                if election.scheduled_close_at
                else None
            ),
        )
        for election in elections
    ]
