# Bug Register — HiShot Tally

**Status**: Active  
**Last Updated**: 2026-12-19  
**Branch**: recovery/engineering-stabilization

---

## Severity Definitions

| Level | Definition | Response Time |
|-------|------------|---------------|
| **P0** | Election integrity, ballot secrecy, credential exposure, data loss | Immediate |
| **P1** | Core functionality, authentication, incorrect results, application crashes | < 24 hours |
| **P2** | Major UX defects, incorrect state handling, reliability issues | < 1 week |
| **P3** | Visual inconsistencies, minor usability problems | Next sprint |

---

## Active Bugs

### BUG-001: Admin Session Cookie & CSRF Token Committed to Git
- **Severity**: P0
- **Component**: Security / Repository
- **File**: `.tmp-build/cookies.txt` (tracked)
- **Description**: Netscape-format cookie file contains valid admin session cookie (`hishot_admin_session=upWbzCcYS43mHwSzLzWBZiTxoFPBlp2m`) and CSRF token (`csrf_token=k3uUhnUG3Y2Eqo7vLBHzD7HTz2R6rzAV`).
- **Impact**: Session hijacking, CSRF protection bypass.
- **Status**: 🔴 Open
- **Fix**: Revoke session, rotate CSRF secret, remove from Git, update `.gitignore`.

### BUG-002: React Hooks Violation in ResultsScreen.tsx
- **Severity**: P0
- **Component**: Frontend Display
- **File**: `frontend/display/src/screens/ResultsScreen.tsx` (lines 87-166, 197-222)
- **Description**: Multiple early returns before `useRef`, `useEffect`, `useMemo` calls. Hook order differs between:
  - No token state (line 87)
  - Loading state (line 109)
  - Invalid token error (line 123)
  - Network error (line 146)
  - Pre-result state (line 197)
  - Results hidden state (line 211)
  - Success state (line 168+)
- **Impact**: Unstable rendering, potential crashes, flickering.
- **Status**: 🔴 Open
- **Fix**: Restructure to single return with conditional rendering inside.

### BUG-003: Clock Re-renders Entire Display Every Second
- **Severity**: P1
- **Component**: Frontend Display
- **File**: `frontend/display/src/components/DisplayLayout.tsx` (lines 10, 13-16)
- **Description**: `setInterval(() => setTime(new Date()), 1000)` updates state in layout component wrapping entire app via `<Outlet />`.
- **Impact**: Full re-render of ResultsScreen, chart, tables every second.
- **Status**: 🔴 Open
- **Fix**: Extract `Clock` component with `React.memo`, isolate from results subtree.

### BUG-004: Mouse Inactivity Handler Leaks Timeouts
- **Severity**: P1
- **Component**: Frontend Display
- **File**: `frontend/display/src/components/DisplayLayout.tsx` (lines 43-47)
- **Description**: `handleMouseMove` creates new `setTimeout` without clearing previous. Multiple overlapping timeouts accumulate on mouse movement.
- **Impact**: Memory leak, unpredictable control visibility, potential stale timer execution.
- **Status**: 🔴 Open
- **Fix**: Use `useRef` for timeout ID, clear previous before setting new.

### BUG-005: API Returns New Timestamp on Every Poll
- **Severity**: P1
- **Component**: Backend Display API
- **File**: `backend/app/api/v1/display.py` (line 202)
- **Description**: `lastUpdated: _utcnow().isoformat()` returns current time on every request, even when election data unchanged.
- **Impact**: Frontend treats every poll as new data, triggers re-renders, cache invalidation.
- **Status**: 🔴 Open
- **Fix**: Return `lastActualUpdate` from score snapshot or election `updated_at`, separate from poll success time.

### BUG-006: Realtime Bypasses Privacy Batching Pipeline
- **Severity**: P1
- **Component**: Backend Display API / Realtime
- **File**: `backend/app/api/v1/display.py` (line 167), `backend/app/services/realtime.py`
- **Description**: `live_results` endpoint calls `compute_scores()` directly instead of reading from batched/outbox pipeline. Two independent result mechanisms exist.
- **Impact**: Hall display can bypass privacy-preserving batching; inconsistent data between admin/display.
- **Status**: 🔴 Open
- **Fix**: Single authoritative pipeline: DB → Outbox → Redis Pub/Sub → Snapshot endpoint.

### BUG-007: Ballots Table Stores Precise Timestamp (`created_at`)
- **Severity**: P1
- **Component**: Database Schema
- **File**: `backend/alembic/versions/20261219_000000_initial_schema.py` (line 187), `backend/app/models/ballot.py` (line 47)
- **Description**: `ballots.created_at` stores `DateTime(timezone=True)` with full timestamp precision. Spec requires only DATE (no time-of-day).
- **Impact**: Correlation attack vector; violates ballot secrecy design.
- **Status**: 🔴 Open
- **Fix**: Migration to remove `created_at` or convert to date-only; application code must not rely on it.

### BUG-008: Voter Participation Duplicates Ballot Weight
- **Severity**: P1
- **Component**: Database Schema
- **File**: `backend/alembic/versions/20261219_000000_initial_schema.py` (line 160), `backend/app/models/voter_participation.py` (line 47)
- **Description**: `voter_participation.weight_snapshot` duplicates `ballots.weight`. Creates correlation path between voter identity and ballot weight.
- **Impact**: Undermines ballot-participation separation; weight correlation attack.
- **Status**: 🔴 Open
- **Fix**: Remove `weight_snapshot` from `voter_participation` via migration.

### BUG-009: verify_scores() is Placeholder
- **Severity**: P1
- **Component**: Backend Scoring
- **File**: `backend/app/services/scoring.py` (lines 196-203)
- **Description**: Function returns `True, []` without any verification logic.
- **Impact**: No integrity verification of live aggregates vs raw ballots.
- **Status**: 🔴 Open
- **Fix**: Implement independent recomputation from raw ballots, compare with aggregates.

### BUG-010: Tie-Breaking Not Per Spec
- **Severity**: P1
- **Component**: Backend Scoring
- **File**: `backend/app/services/scoring.py` (lines 94-96, 211-231)
- **Description**: 
  - Sorting uses alphabetical name as final tiebreaker instead of seeded lottery
  - `resolve_tie_lottery()` exists but not integrated into ranking
  - No commitment/reveal protocol for verifiable lottery
- **Impact**: Non-deterministic, non-verifiable tie resolution; violates election rules.
- **Status**: 🔴 Open
- **Fix**: Implement full tie-breaking: score → distinct ballot count → seeded lottery with commitment.

### BUG-011: External Google Fonts Dependency
- **Severity**: P2
- **Component**: Frontend (All Apps)
- **Files**: 
  - `frontend/admin/index.html` (lines 8-10)
  - `frontend/display/index.html` (lines 8-10)
  - `frontend/voter/index.html` (lines 11-12)
- **Description**: All three apps load Vazirmatn from `fonts.googleapis.com`, violating self-hosting requirement.
- **Impact**: External runtime dependency, privacy leak, offline failure.
- **Status**: 🔴 Open
- **Fix**: Download Vazirmatn to `frontend/shared/public/fonts/vazirmatn/`, update CSS `@font-face`, remove external links.

### BUG-012: No Test Suite Exists
- **Severity**: P2
- **Component**: Testing
- **Files**: `tests/` directory empty (only subdirectories)
- **Description**: Despite documentation references, no pytest, Vitest, or Playwright tests exist.
- **Impact**: No regression protection, no CI validation.
- **Status**: 🔴 Open
- **Fix**: Create comprehensive test suite per specification.

### BUG-013: Chart May Restart Animations on Parent Render
- **Severity**: P2
- **Component**: Frontend Display
- **File**: `frontend/display/src/screens/ResultsScreen.tsx` (lines 366-400)
- **Description**: `ResponsiveContainer` and `BarChart` remount/re-animate when parent re-renders due to clock updates or other layout changes.
- **Impact**: Visual flickering, animation restart on unchanged data.
- **Status**: 🟡 Investigating
- **Fix**: Ensure stable `chartData` reference, isolate chart from parent renders, disable animation when data unchanged.

### BUG-014: Missing Partial Unique Index for Submitted Participation
- **Severity**: P2
- **Component**: Database Schema
- **File**: `backend/alembic/versions/20261219_000000_initial_schema.py` (lines 170-174)
- **Description**: Migration creates partial unique index with `WHERE state = 'submitted'` but SQLAlchemy model uses `postgresql_where=state == ParticipationState.SUBMITTED` which may not generate identical SQL.
- **Impact**: Potential constraint mismatch between migration and ORM.
- **Status**: 🟡 Investigating
- **Fix**: Verify generated SQL matches intent; align migration and model.

### BUG-015: Display Token Legacy Path Uses Created_At Ordering
- **Severity**: P2
- **Component**: Backend Display API
- **File**: `backend/app/api/v1/display.py` (line 105)
- **Description**: Legacy token lookup orders by `Election.created_at` which may not be deterministic for multiple elections with same token hash.
- **Impact**: Unpredictable election resolution for legacy tokens.
- **Status**: 🟢 Low Risk
- **Fix**: Add secondary ordering or require explicit election_slug.

---

## Fixed Bugs

*None yet - recovery branch just created*

---

## Verification Checklist

For each fixed bug, verify:
- [ ] Root cause identified and documented
- [ ] Fix implemented with minimal change
- [ ] Regression test added
- [ ] Manual verification performed
- [ ] Screenshots captured (for UI bugs)
- [ ] Documentation updated