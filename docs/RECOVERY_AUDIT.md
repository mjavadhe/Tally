# Recovery Audit Report

**Date**: 2026-12-19  
**Branch**: recovery/engineering-stabilization  
**Base Commit**: 56f4c1b (first commit)

---

## 1. Repository State

### 1.1 Git Status
- **Clean working tree**: No uncommitted changes
- **Current branch**: main (tracking origin/main)
- **HEAD commit**: 56f4c1b "first commit"

### 1.2 Tracked Temporary Artifacts (SECURITY INCIDENT)
The following directories are tracked by Git but should be ignored:

| Directory | Files Tracked | Severity |
|-----------|---------------|----------|
| `.tmp-build/` | 142 files | P0 - Contains admin session cookie + CSRF token |
| `.tmp-display_test/` | Chrome profile data | P1 - Browser automation artifacts |
| `.tmp-verify/` | Empty | P3 |

**Critical Finding**: `cookies.txt` contains an administrative session cookie (`hishot_admin_session`) and CSRF token (`csrf_token`). These credentials must be treated as compromised.

### 1.3 Docker Volumes
No existing Docker volumes found (clean environment).

---

## 2. Security Incident: Publicly Committed Temporary Files

### 2.1 Exposed Files in `.tmp-build/`
| File | Content | Risk |
|------|---------|------|
| `cookies.txt` | Admin session cookie + CSRF token | P0 - Session hijacking |
| `bootstrap-login.json` | Error response | P2 |
| `login.json` | Admin email + password (test) | P2 - Credential exposure |
| `login2.json` | Bootstrap admin credentials | P2 - Credential exposure |
| `login2-resp.json` | Admin login response with tokens | P1 - Token exposure |
| `dash.json` | Dashboard data with election info | P2 - Data exposure |
| `me.json` | Super-admin profile data | P1 - Privilege exposure |
| `admin-token-generate*.mjs` | Token generation scripts | P2 |
| `admin-probe.mjs`, `admin-state.mjs` | Admin API probes | P2 |

### 2.2 Required Actions
1. [ ] Remove all `.tmp-build/`, `.tmp-display_test/`, `.tmp-verify/` from Git tracking
2. [ ] Add correct `.gitignore` rules
3. [ ] Revoke exposed admin session
4. [ ] Rotate CSRF secret
5. [ ] Scan Git history for other secrets
6. [ ] Prepare history cleanup plan if needed

---

## 3. Critical Bug: Hall Display Flickering

### 3.1 Root Causes Identified

#### A. Rules of Hooks Violation (`ResultsScreen.tsx`)
- Multiple early returns **before** `useRef`, `useEffect`, `useMemo` calls
- Hook order changes between loading, error, pre-result, and results states
- This violates React's Rules of Hooks and causes unstable rendering

#### B. Parent-Driven Unnecessary Rendering (`DisplayLayout.tsx`)
- `setInterval(() => setTime(new Date()), 1000)` updates clock every second
- Clock state lives in layout component containing entire display
- Every second causes full re-render of ResultsScreen, chart, tables

#### C. Incorrect Mouse Inactivity Handling (`DisplayLayout.tsx`)
- `handleMouseMove` creates new timeout without clearing previous
- Multiple overlapping timeouts accumulate
- Memory leak and unpredictable control visibility

#### D. Unstable API Response Semantics (`display.py`)
- `lastUpdated` returns `datetime.now(timezone.utc)` on **every** request
- Frontend receives new timestamp even when data unchanged
- Triggers React Query cache miss and full redraw

#### E. Chart Rendering Issues (`ResultsScreen.tsx`)
- Recharts `BarChart` re-renders on parent updates
- `chartData` memoization depends on `sortedResults` which is stable
- But parent re-renders from clock cause chart remount/animation restart

---

## 4. Architecture Issues

### 4.1 Realtime Bypass (`display.py:167`)
```python
scores = await compute_scores(election.id)
```
Directly calls `compute_scores()` instead of using batched outbox/Redis pipeline. Two independent result-delivery mechanisms exist.

### 4.2 Ballot Schema Issues
| Table | Problem | Severity |
|-------|---------|----------|
| `ballots` | Has `created_at` with timestamp (prohibited) | P1 |
| `voter_participation` | Has `weight_snapshot` duplicating ballot weight | P1 |
| Both | Store submission dates in both table groups | P1 |

### 4.3 Scoring Engine Gaps (`scoring.py`)
- `verify_scores()` returns `True` without verification (line 203)
- `run_worked_example_test()` contains only `pass` (line 247)
- Tie-breaking uses alphabetical ordering instead of seeded lottery
- No independent verification against raw ballots

### 4.4 External Runtime Dependencies
All three `index.html` files reference Google Fonts:
```html
<link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@300;400;500;600;700;800&display=swap" rel="stylesheet">
```
Violates self-hosting requirement.

### 4.5 Missing Test Suite
No test files found in `tests/` directory despite documentation references.

---

## 5. Bug Register Summary

| ID | Severity | Component | Description |
|----|----------|-----------|-------------|
| BUG-001 | P0 | Security | Admin session cookie + CSRF token committed to Git |
| BUG-002 | P0 | Display | React Hooks violation causing unstable render order |
| BUG-003 | P1 | Display | Clock re-renders entire display every second |
| BUG-004 | P1 | Display | Mouse inactivity handler creates leaking timeouts |
| BUG-005 | P1 | Display | API returns new timestamp on every poll |
| BUG-006 | P1 | Architecture | Realtime bypasses batching/privacy pipeline |
| BUG-007 | P1 | Database | `ballots.created_at` stores precise timestamp |
| BUG-008 | P1 | Database | `weight_snapshot` duplicates ballot weight |
| BUG-009 | P1 | Scoring | `verify_scores()` is placeholder |
| BUG-010 | P1 | Scoring | Tie-breaking not per spec |
| BUG-011 | P2 | Security | External Google Fonts dependency |
| BUG-012 | P2 | Testing | No test suite exists |
| BUG-013 | P2 | Display | Chart may restart animations on parent render |

---

## 6. Next Steps (Priority Order)

### Stage 1: Security Recovery
1. Remove temporary artifacts from Git
2. Update `.gitignore`
3. Revoke compromised credentials
4. Scan history for secrets

### Stage 2: Hall Display Stabilization
1. Fix React Hooks violation in `ResultsScreen.tsx`
2. Extract clock to memoized component
3. Fix mouse inactivity controller
4. Stabilize API response (`lastUpdated` semantics)
5. Prevent unchanged-data redraws

### Stage 3: Realtime & Privacy
1. Implement authoritative outbox → Redis → WebSocket pipeline
2. Remove direct `compute_scores()` call from display endpoint
3. Implement snapshot/resync
4. Run privacy attack simulation

### Stage 4: Ballot & Scoring Integrity
1. Create migrations to fix schema
2. Implement real `verify_scores()`
3. Implement seeded lottery tie-breaking
4. Test worked example

### Stage 5: Complete UX/UI Recovery
1. Audit all three apps
2. Fix RTL/responsive issues
3. Self-host fonts
4. Visual regression testing

### Stage 6: Security & Performance Hardening
1. Run security scans
2. Load testing
3. Chaos testing

### Stage 7: Final Validation
1. Fresh deployment
2. Full simulated election
3. Independent verification
4. Complete documentation