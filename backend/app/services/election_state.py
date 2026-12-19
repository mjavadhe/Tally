# HiShot Tally — Election lifecycle helpers
# Time-based state transitions are applied lazily ("sync on read/write") so the
# platform does not depend on a separate scheduler being alive.

from datetime import timezone

import pendulum
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.election import Election, ElectionState


def _as_utc(value):
    """Make a DB datetime comparable with pendulum.now('UTC')."""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


async def sync_scheduled_state(session: AsyncSession, election: Election) -> bool:
    """Apply due schedule transitions in memory.

    - SCHEDULED  -> OPEN   when scheduled_open_at has passed
    - OPEN/PAUSED -> CLOSED when scheduled_close_at has passed

    The caller is responsible for committing the session (the object is mutated
    in place). Returns True when a transition happened.
    """
    now = pendulum.now("UTC")
    changed = False

    if election.state == ElectionState.SCHEDULED:
        open_at = _as_utc(election.scheduled_open_at)
        if open_at is not None and now >= open_at:
            election.state = ElectionState.OPEN
            changed = True

    if election.state in (ElectionState.OPEN, ElectionState.PAUSED):
        close_at = _as_utc(election.scheduled_close_at)
        if close_at is not None and now >= close_at:
            election.state = ElectionState.CLOSED
            changed = True

    return changed
