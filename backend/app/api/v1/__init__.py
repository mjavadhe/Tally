# HiShot Tally — API v1 Router

from fastapi import APIRouter

from app.api.v1 import auth, voter, admin, display, observer, health, elections

router = APIRouter()

# Public health
router.include_router(health.router, tags=["health"])

# Public election listing (voter landing page)
router.include_router(elections.router, tags=["elections"])

# Voter authentication & flow
router.include_router(auth.router, prefix="/elections/{election_slug}", tags=["voter-auth"])

# Voter voting flow
router.include_router(voter.router, prefix="/elections/{election_slug}", tags=["voter"])

# Admin panel
router.include_router(admin.router, prefix="/admin", tags=["admin"])

# Hall display
router.include_router(display.router, prefix="/display", tags=["display"])

# Observer (read-only)
router.include_router(observer.router, prefix="/observer", tags=["observer"])