# HiShot Tally — Real-time Service
# Batched updates for privacy-preserving live results

import asyncio
import json
import random
import time
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID
import structlog

import redis.asyncio as redis

from app.core.config import settings

logger = structlog.get_logger()


# ---------------------------------------------------------------------------
# Data Structures
# ---------------------------------------------------------------------------
@dataclass
class ElectionAggregate:
    """In-memory aggregate for an election (mirrored in Redis)."""
    candidate_scores: dict[str, int] = field(default_factory=dict)  # candidate_id -> score
    participation_count: int = 0
    last_seq_num: int = 0
    last_broadcast: float = 0
    pending_ballots: int = 0
    election_id: str = ""


# Global state (per worker)
_election_aggregates: dict[str, ElectionAggregate] = {}


# ---------------------------------------------------------------------------
# Redis Pub/Sub
# ---------------------------------------------------------------------------
def get_redis_client() -> redis.Redis:
    """Get Redis client for pub/sub."""
    return redis.from_url(
        settings.redis_url_resolved,
        decode_responses=True,
        max_connections=settings.redis_max_connections,
    )


def election_channel(election_id: str) -> str:
    """Redis channel name for election realtime updates."""
    return f"election:{election_id}:results"


async def publish_to_channel(election_id: str, message: dict) -> None:
    """Publish message to election channel."""
    client = get_redis_client()
    try:
        await client.publish(election_channel(election_id), json.dumps(message))
    finally:
        await client.close()


# ---------------------------------------------------------------------------
# Ballot Finalized Event Handler
# ---------------------------------------------------------------------------
async def publish_ballot_finalized(
    election_id: str | UUID,
    ballot_id: str | UUID,
    weight: int,
    candidate_ids: list[str | UUID],
) -> None:
    """
    Called when a ballot is finalized.
    Increments local aggregates and schedules batched broadcast.
    """
    election_id_str = str(election_id)

    # Get or create aggregate
    if election_id_str not in _election_aggregates:
        _election_aggregates[election_id_str] = ElectionAggregate(election_id=election_id_str)

    agg = _election_aggregates[election_id_str]

    # Update scores
    for cid in candidate_ids:
        cid_str = str(cid)
        agg.candidate_scores[cid_str] = agg.candidate_scores.get(cid_str, 0) + weight

    agg.participation_count += 1
    agg.pending_ballots += 1

    # Check if we should broadcast
    await _maybe_broadcast(election_id_str, agg)


async def _maybe_broadcast(election_id: str, agg: ElectionAggregate) -> None:
    """Check batching conditions and broadcast if met."""
    now = time.time()

    time_condition = (now - agg.last_broadcast) >= settings.realtime_batch_window_seconds
    count_condition = agg.pending_ballots >= settings.realtime_batch_min_ballots

    if not (time_condition or count_condition):
        return

    # Add jitter
    jitter = random.uniform(0, settings.realtime_batch_jitter_seconds)
    await asyncio.sleep(jitter)

    # Re-check after jitter (another worker might have broadcast)
    if agg.pending_ballots == 0:
        return

    # Build broadcast message
    # Get candidate info for ranking
    from app.core.database import create_session
    from app.models.candidate import Candidate
    from sqlalchemy import select

    session = create_session()
    try:
        result = await session.execute(
            select(Candidate.id, Candidate.name)
            .where(Candidate.election_id == UUID(election_id))
        )
        candidates = {str(row[0]): row[1] for row in result}
    finally:
        await session.close()

    # Sort by score desc, then by candidate name for stable ordering
    sorted_candidates = sorted(
        candidates.items(),
        key=lambda x: (-agg.candidate_scores.get(x[0], 0), x[1])
    )

    message = {
        "type": "results_update",
        "seq_num": agg.last_seq_num + 1,
        "timestamp": time.time(),
        "candidates": [
            {
                "id": cid,
                "name": name,
                "score": agg.candidate_scores.get(cid, 0),
                "rank": idx + 1,
            }
            for idx, (cid, name) in enumerate(sorted_candidates)
        ],
        "participation": {
            "voted": agg.participation_count,
            "eligible": 0,  # Will be filled by frontend from election data
        },
        "winners_cutoff_rank": 5,  # Default, will be overridden by election rules
    }

    # Broadcast
    await publish_to_channel(election_id, message)

    # Update aggregate
    agg.last_seq_num = message["seq_num"]
    agg.last_broadcast = time.time()
    agg.pending_ballots = 0

    logger.info("realtime_broadcast", election_id=election_id, seq_num=message["seq_num"])


# ---------------------------------------------------------------------------
# Snapshot Generation (for new connections)
# ---------------------------------------------------------------------------
async def get_election_snapshot(election_id: str) -> dict:
    """Get full current state for a new WebSocket connection."""
    from app.core.database import create_session
    from app.models.candidate import Candidate
    from app.models.election import Election
    from sqlalchemy import select
    from uuid import UUID

    session = create_session()
    try:
        # Get election for winners count
        election_result = await session.execute(
            select(Election).where(Election.id == UUID(election_id))
        )
        election = election_result.scalar_one_or_none()

        # Get all candidates
        candidates_result = await session.execute(
            select(Candidate.id, Candidate.name)
            .where(Candidate.election_id == UUID(election_id))
            .order_by(Candidate.display_order)
        )
        candidates = {str(row[0]): row[1] for row in candidates_result}

        # Get current scores from DB (authoritative)
        from app.models.ballot import Ballot, BallotSelection
        from sqlalchemy import func

        scores_result = await session.execute(
            select(BallotSelection.candidate_id, func.sum(Ballot.weight))
            .join(Ballot, BallotSelection.ballot_id == Ballot.id)
            .where(Ballot.election_id == UUID(election_id))
            .group_by(BallotSelection.candidate_id)
        )
        scores = {str(row[0]): row[1] for row in scores_result}

        # Get participation count
        from app.models.voter_participation import VoterParticipation, ParticipationState
        participation_result = await session.execute(
            select(func.count(VoterParticipation.id))
            .where(
                VoterParticipation.election_id == UUID(election_id),
                VoterParticipation.state == ParticipationState.SUBMITTED,
            )
        )
        participation_count = participation_result.scalar() or 0

        # Get total eligible
        eligible_result = await session.execute(
            select(func.count(Voter.id))
            .where(Voter.election_id == UUID(election_id))
        )
        eligible_count = eligible_result.scalar() or 0

        # Build sorted list
        sorted_candidates = sorted(
            candidates.items(),
            key=lambda x: (-scores.get(x[0], 0), x[1])
        )

        return {
            "type": "snapshot",
            "seq_num": _election_aggregates.get(election_id, ElectionAggregate(election_id=election_id)).last_seq_num,
            "candidates": [
                {
                    "id": cid,
                    "name": name,
                    "score": scores.get(cid, 0),
                    "rank": idx + 1,
                }
                for idx, (cid, name) in enumerate(sorted_candidates)
            ],
            "participation": {
                "voted": participation_count,
                "eligible": eligible_count,
            },
            "winners_cutoff_rank": election.winners_count if election else 5,
            "election_state": election.state.value if election else "unknown",
        }
    finally:
        await session.close()


# ---------------------------------------------------------------------------
# Participation Update (for admin panel)
# ---------------------------------------------------------------------------
async def publish_voter_participation_update(election_id: str, voted_count: int, eligible_count: int) -> None:
    """Publish participation count update."""
    message = {
        "type": "participation_update",
        "timestamp": time.time(),
        "participation": {
            "voted": voted_count,
            "eligible": eligible_count,
        },
    }
    await publish_to_channel(election_id, message)


# ---------------------------------------------------------------------------
# Background Worker: Outbox Processor
# ---------------------------------------------------------------------------
async def process_outbox_events() -> None:
    """Process outbox events and publish to Redis."""
    from app.core.database import create_session
    from app.models.outbox import OutboxEvent
    from sqlalchemy import select

    client = get_redis_client()
    try:
        while True:
            session = create_session()
            try:
                # Get unpublished events
                result = await session.execute(
                    select(OutboxEvent)
                    .where(OutboxEvent.published_at.is_(None))
                    .order_by(OutboxEvent.seq_num)
                    .limit(100)
                )
                events = result.scalars().all()

                for event in events:
                    try:
                        message = {
                            "type": event.event_type,
                            "seq_num": event.seq_num,
                            "payload": event.payload_json,
                            "timestamp": time.time(),
                        }
                        await client.publish(election_channel(str(event.election_id)), json.dumps(message))
                        event.published_at = sa.func.now()
                        await session.commit()
                    except Exception as e:
                        event.publish_attempts += 1
                        event.last_error = str(e)
                        await session.commit()
                        logger.error("outbox_publish_failed", event_id=str(event.id), error=str(e))

            finally:
                await session.close()

            await asyncio.sleep(1)  # Poll interval
    finally:
        await client.close()


# Import at top
import sqlalchemy as sa
from uuid import UUID