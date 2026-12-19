# Architectural Decisions — HiShot Tally

**Status**: Living document  
**Last Updated**: 2026-12-19  
**Branch**: recovery/engineering-stabilization

---

## Decision Record Format

Each decision records:
- **Context**: What problem was being solved
- **Decision**: What was chosen
- **Consequences**: Trade-offs and follow-up work
- **Related**: Links to bugs, docs, or other decisions

---

## DEC-001: Technology Stack (Pre-approved)
- **Context**: Project specification mandates specific stack.
- **Decision**: 
  - Backend: Python 3.12+, FastAPI, SQLAlchemy 2, Alembic
  - Database: PostgreSQL 16
  - Cache/Queue: Redis 7
  - Frontend: React 18, TypeScript, Vite
  - Styling: Tailwind CSS + CSS variables
  - Proxy: Caddy
  - Deployment: Docker Compose
  - Testing: pytest, Hypothesis, Vitest, Playwright
  - Load: k6 or Locust
  - Security: Bandit, pip-audit, npm audit, Semgrep
- **Consequences**: No framework substitutions without compelling technical reason.
- **Related**: Project specification

---

## DEC-002: Ballot Secrecy Architecture — Separation of Concerns
- **Context**: Weighted voting inherently allows weight-based correlation. Must minimize additional correlation paths.
- **Decision**: Three-table separation:
  1. `voter_participation` — voter identity + participation state only
  2. `ballots` — UUIDv4 ballot + weight + receipt_hash + date only
  3. `ballot_selections` — ballot_id + candidate_id only
- **Consequences**: 
  - No FK from ballots to voters or voter_participation
  - Receipt_hash only on ballots (voter knows receipt, admin sees hash)
  - Participation table must NOT have receipt_hash or candidate selections
  - Weight stored ONLY on ballots (not duplicated on participation)
  - Submission timestamp: date-only on ballots; coarse date optional on participation
- **Related**: BUG-007, BUG-008, Project specification §6

---

## DEC-003: Realtime Architecture — Authoritative Outbox Pipeline
- **Context**: Current code has two result-delivery mechanisms (direct compute_scores + batched Redis).
- **Decision**: Single pipeline:
  1. Final ballot committed in PostgreSQL (same transaction)
  2. Outbox event written in same transaction
  3. Background worker publishes to Redis Pub/Sub
  4. Election-level monotonically increasing sequence number
  5. Privacy batching: min ballots + time window + jitter
  6. Consistent snapshot endpoint for new connections
  7. WebSocket with SSE/polling fallback
  8. Auto-reconnect with exponential backoff + jitter
  9. Full snapshot resync after reconnect
- **Consequences**: 
  - Remove direct `compute_scores()` call from `/display/.../results/live`
  - Display/admin must use same protected feed
  - No per-ballot events exposed to display
- **Related**: BUG-006, Project specification §5

---

## DEC-004: Privacy Batching Parameters
- **Context**: Weighted voting with known weights leaks information through score deltas.
- **Decision**: Configurable batching:
  - `realtime_batch_min_ballots`: Minimum ballots before broadcast (default: 5)
  - `realtime_batch_window_seconds`: Max time to wait (default: 30)
  - `realtime_batch_jitter_seconds`: Random delay 0-X seconds (default: 5)
  - Release only batched aggregates, never individual deltas
  - Hall display: rankings + batched scores only, NO vote counts, NO percentages
  - Admin: same feed as display
- **Consequences**: 
  - Larger batches = better privacy, higher latency
  - Must run attack simulation to validate parameters
  - Rank-only publication during voting as fallback
- **Related**: BUG-006, Project specification §5.1, §5.2

---

## DEC-005: Tie-Breaking Protocol
- **Context**: Spec requires deterministic ranking with seeded lottery for ties.
- **Decision**: 
  1. Primary: Score (descending)
  2. Secondary: Distinct ballot count / voter count (descending)
  3. Tertiary: Verifiable seeded lottery
     - Seed = SHA256(election_id || finalized_hash || "tiebreak")
     - Commitment: Publish hash of seed BEFORE election
     - Reveal: Publish seed AFTER election closure
     - Deterministic shuffle using seed
- **Consequences**: 
  - Alphabetical ordering REMOVED as tiebreaker
  - Requires election finalization hash for seed
  - Must document protocol for audit
- **Related**: BUG-010, Project specification §7

---

## DEC-006: Display Token & Realtime Auth
- **Context**: Hall display and admin need realtime results; voters must NOT have realtime access.
- **Decision**: Single authenticated route:
  - Display: Token-scoped (display_token), polling or WebSocket
  - Admin: Session-scoped, same WebSocket endpoint
  - Both receive identical privacy-protected payloads
  - Voters: No realtime endpoint access
- **Consequences**: 
  - WebSocket auth distinguishes display_token vs admin_session
  - Same message format for both
  - Token revocation immediately cuts display access
- **Related**: Project specification §5

---

## DEC-007: Self-Hosted Assets Only
- **Context**: Spec requires all runtime assets self-hosted.
- **Decision**: 
  - Vazirmatn font: Downloaded to `frontend/shared/public/fonts/vazirmatn/`
  - Icons: Lucide React (bundled, no CDN)
  - No external CSS/JS/fonts at runtime
  - Build-time downloads acceptable (Docker build)
- **Consequences**: 
  - Remove Google Fonts links from all index.html
  - Add @font-face in shared CSS
  - Verify via browser network tab
- **Related**: BUG-011, Project specification §10

---

## DEC-008: Receipt Verification Endpoint
- **Context**: Voters must verify ballot inclusion without revealing choices.
- **Decision**: 
  - Endpoint: `GET /api/v1/receipts/verify?code=<receipt_code>`
  - Validates receipt secret against stored hash
  - Returns ONLY: `{ exists: true, election_date: "YYYY-MM-DD" }`
  - Rate-limited (per IP + per receipt code)
  - No candidate choices, no weight, no participation status
- **Consequences**: 
  - Receipt hash stored only on ballots table
  - Verification endpoint cannot be used for enumeration
- **Related**: Project specification §6

---

## DEC-009: Session Management — Newest Wins
- **Context**: Spec says "Newest voter session wins" with 30min idle / 4hr absolute timeout.
- **Decision**: 
  - On new login: revoke all existing sessions for that voter/election
  - Idle timeout: 30 minutes (update `last_seen_at` on activity)
  - Absolute timeout: 4 hours from creation
  - Cleanup via background task or on-session-access
- **Consequences**: 
  - Single active session per voter per election
  - No concurrent voting from multiple devices
- **Related**: Project specification §11

---

## DEC-010: Election State Machine
- **Context**: Spec defines specific election states and transitions.
- **Decision**: States: `draft` → `configured` → `scheduled` → `open` → `paused` → `closed` → `finalized`
- **Transitions**:
  - `draft` → `configured`: Admin completes wizard
  - `configured` → `scheduled`: Admin sets schedule
  - `scheduled` → `open`: Automatic at scheduled_open_at
  - `open` ↔ `paused`: Admin action
  - `open`/`paused` → `closed`: Automatic at scheduled_close_at or admin
  - `closed` → `finalized`: Admin action (irreversible)
- **Consequences**: 
  - Lazy state transitions via `sync_scheduled_state()`
  - Display polls status endpoint for schedule
- **Related**: Project specification, `backend/app/services/election_state.py`

---

## DEC-011: Scoring Verification — Independent Recomputation
- **Context**: `verify_scores()` currently returns `True` without verification.
- **Decision**: 
  - `verify_scores(election_id)` recomputes from raw ballots independently
  - Compares with any maintained aggregates (Redis, snapshots)
  - Returns `(bool, discrepancies[])`
  - Runs: on election closure, before finalization, periodically (cron), on-demand
- **Consequences**: 
  - Must be performant for large elections
  - Can use same SQL as `compute_scores()`
  - Alerts on any discrepancy
- **Related**: BUG-009, Project specification §7

---

## DEC-012: Frontend Architecture — Three Apps + Shared
- **Context**: Three distinct UIs with shared design system.
- **Decision**: 
  - `frontend/voter` — Voter SPA (mobile-first, RTL)
  - `frontend/admin` — Admin SPA (desktop-first, RTL)
  - `frontend/display` — Hall display SPA (projector, dark theme, RTL)
  - `frontend/shared` — Components, hooks, utils, CSS
  - Vite multi-app config with aliases
- **Consequences**: 
  - Shared CSS variables for theming
  - Shared Persian utilities (digits, Jalali dates)
  - Each app has own `index.html`, entry point
- **Related**: Project specification

---

## DEC-013: Docker Compose — Dev vs Prod Separation
- **Context**: Development needs hot-reload, bind mounts; production needs built images, no volumes.
- **Decision**: Two separate Compose files:
  - `docker-compose.yml` — Development (bind mounts, Vite dev servers, mock SMS)
  - `docker-compose.prod.yml` — Production (built images, Caddy HTTPS, real SMS)
  - Never combine
- **Consequences**: 
  - Dev: `docker compose -f infra/docker/docker-compose.yml up`
  - Prod: `docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml up`
- **Related**: Project specification

---

## DEC-014: CSS Variables + Tailwind for Design System
- **Context**: Need consistent theming, RTL, dark/light modes.
- **Decision**: 
  - CSS variables for colors, spacing, radii, typography
  - Tailwind for utility classes
  - `data-theme` attribute on `<html>` for light/dark
  - Vazirmatn via @font-face in shared CSS
  - Logical properties (`margin-inline-start`) not hardcoded left/right
- **Consequences**: 
  - Single source of truth for design tokens
  - Easy theme switching
  - RTL via `dir="rtl"` on `<html>`
- **Related**: Project specification §8.1

---

## DEC-015: Score Snapshots for Time-Series Charts
- **Context**: Need historical data for charts without storing per-ballot events.
- **Decision**: 
  - `score_snapshots` table: 30-second buckets per candidate
  - Aggregated scores only, no individual ballot data
  - Used for admin charts, not hall display
  - Hall display uses realtime batched feed
- **Consequences**: 
  - Separate from realtime pipeline
  - Storage grows linearly with time × candidates
  - Cleanup policy needed for old elections
- **Related**: `backend/app/models/score_snapshot.py`, `backend/app/services/scoring.py:154`

---

## Pending Decisions

| ID | Topic | Status |
|----|-------|--------|
| DEC-016 | Exact privacy batching parameters (min ballots, window, jitter) | Pending attack simulation |
| DEC-017 | TOTP enrollment UI for admins | Not in current scope |
| DEC-018 | Celery Beat for periodic tasks (cleanup, verification) | Deferred |
| DEC-019 | PDF export requirement | Spec says Excel only |
| DEC-020 | Observer role realtime access | Spec says same as admin |

---

## Decision Log

| Date | Decision | Author | Commit |
|------|----------|--------|--------|
| 2026-12-19 | DEC-001 through DEC-015 documented | Recovery Team | — |