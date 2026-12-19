# HiShot Tally — Admin & Display API Contract (local wiring phase)

This document is the shared contract between the backend and the three frontends for the
"finish/wire everything" milestone. Keep the shapes here stable; update this file first if a
shape must change.

Base URL in development: `http://localhost:8000/api/v1` (Vite apps call it directly via CORS),
or same-origin `/api/v1` through Caddy builds. All paths below include the `/api/v1` prefix.

Auth cookies:
- Voter: `hishot_session` (existing). Voter CSRF cookie: `csrf_token`.
- Admin: `hishot_admin_session` (new; **must not** clash with the voter cookie) + `csrf_token`.
  Admin cookie is HttpOnly, SameSite=Lax, path `/`; secure/domain follow the existing
  `SESSION_COOKIE_*` settings.
- FastAPI errors should use `HTTPException(status_code=..., detail={"code": "...", "message": "..."})`.
  Frontends read `error.response?.data?.detail?.message`.
- All timestamps are ISO 8601 strings. Election schedule inputs: naive ISO datetimes are
  interpreted in that election's `timezone`; responses are timezone-aware ISO strings.

Seed data (dev): org `test-physicians`; election title «انتخاب هیئت مدیره تست»,
slug `test-election-001`, state draft; 5 candidates; 10 voters (`09123456789` … `09123456798`);
admins `admin@test.local` / `TestPass123!` (superadmin) and `election@test.local` / `TestPass123!`.

---

## 1. Admin API (`/api/v1/admin`)

`backend/app/api/v1/admin.py` is included with prefix `/admin`, so the router declared in that
file must **not** add its own `/admin` prefix. Public auth login lives at `/admin/auth/login`;
every other admin endpoint requires a valid admin session and should return `401`
`{"code": "NOT_AUTHENTICATED", "message": "احراز هویت نشده"}` (or `INVALID_SESSION`) when the
cookie is missing/invalid. Admin sessions are scoped to the admin's organization: admins may
only touch elections in their organization (`AdminUser.organization_id`); a superadmin may
access all organizations. Seed admin is a superadmin.

### 1.1 Admin auth

`POST /admin/auth/login`
```json
// request
{ "email": "admin@test.local", "password": "TestPass123!", "totp_code": "123456" }
```
Response:
```json
{ "requires_totp": false, "admin": { "id": "...", "email": "admin@test.local", "role": "super_admin", "is_superadmin": true, "organization_id": "...", "organization_name": "..." }, "message": "ورود موفق" }
```
- If the admin has `totp_enabled` **and** `totp_secret`, require a valid `totp_code` via pyotp
  before creating the session. If no code was supplied, return 401 with
  `{"code": "TOTP_REQUIRED", "message": "کد تایید دو مرحله‌ای را وارد کنید"}`. (Seed admin has
  `totp_enforced=True` but no secret — treat as "TOTP not configured", do **not** block login.)
- Wrong email/password → 401 `{"code": "INVALID_CREDENTIALS", "message": "ایمیل یا رمز عبور نادرست است"}`.
- Inactive admin → 403 `ACCOUNT_DISABLED`.
- On success: create `AdminSession` (token generated with a secure random token, stored as
  SHA-256 via `hash_receipt_code`; csrf_token via `generate_token(32)`), set the
  `hishot_admin_session` cookie and a JS-readable `csrf_token` cookie. Update `last_login_at`.
  Log `admin_login` audit event.

`GET /admin/auth/me` → `AdminUserDTO` (`{id,email,role,is_superadmin,organization_id,organization_name}`).

`POST /admin/auth/logout` → `{ "message": "خروج موفق" }`; revoke current session, clear cookie.

`POST /admin/auth/change-password`
```json
{ "current_password": "...", "new_password": "..." }
```
→ `{ "message": "رمز عبور تغییر کرد" }`; validate new password (min 8 chars, existing
`validate_password_strength` helper if suitable), verify current password, update hash, revoke
other admin sessions, audit.

### 1.2 Admin DTOs

```ts
type ElectionState = 'draft'|'configured'|'scheduled'|'open'|'paused'|'closed'|'finalized';

interface AdminElection {
  id: string; organization_id: string;
  title: string; slug: string; description: string|null; welcome_message: string|null;
  state: ElectionState;
  max_selections: number; winners_count: number; empty_ballot_allowed: boolean;
  tiebreak_rule: string; ballot_order: string; show_live_results: boolean;
  timezone: string;
  scheduled_open_at: string|null; scheduled_close_at: string|null;
  created_at: string; updated_at: string;
  finalized_at: string|null; finalized_hash: string|null;
  candidates_count: number; voters_count: number; total_voted: number;
  display_token_active: boolean;
}

interface AdminCandidate {
  id: string; election_id: string; name: string;
  description: string|null; photo_path: string|null; display_order: number;
}

interface AdminVoter {
  id: string; election_id: string; display_name: string; mobile: string;
  national_code: string|null; weight: number;
  status: 'active'|'blocked';           // late_added stored rows are returned as 'active'
  voted: boolean; participation_state: string;
  submitted_date: string|null;           // YYYY-MM-DD
  has_draft: boolean; created_at: string;
}

interface AdminDashboard {
  elections_total: number; active_elections: number; scheduled_elections: number;
  voters_total: number; votes_total: number; participation_rate: number; // 0..100
  finalized_elections: number; recent_elections: AdminElection[];
}
```
Notes:
- `show_live_results` comes from `settings_json["show_live_results"]` (default true).
- `empty_ballot_allowed` comes from `rules_json["empty_ballot_allowed"]` (default false).
- `display_token_active` is true if there is a non-revoked, non-expired `DisplayToken` row or
  `election.display_token_hash` is set.

### 1.3 Dashboard

`GET /admin/dashboard` → `AdminDashboard`. `active_elections` = OPEN; `scheduled_elections` =
SCHEDULED. `recent_elections` = up to 5 most recently created AdminElection rows (with counts).
Voter/vote totals are aggregated over the admin's visible elections.

### 1.4 Elections

`GET /admin/elections` → `AdminElection[]` (newest first).

`GET /admin/elections/{election_id}` → `AdminElection` (404 `ELECTION_NOT_FOUND`).

`POST /admin/elections`
```json
{
  "title": "انتخاب ...", "slug": "my-election-1404",
  "description": "optional", "welcome_message": "optional",
  "timezone": "Asia/Tehran",
  "scheduled_open_at": "2026-03-20T09:00:00+03:30", "scheduled_close_at": null,
  "max_selections": 3, "winners_count": 3,
  "empty_ballot_allowed": false, "show_live_results": true,
  "tiebreak_rule": "voters_count_then_lottery", "ballot_order": "randomized_per_voter"
}
```
→ 201 `AdminElection`; state starts `draft`. Defaults: `max_selections` = 
`settings.default_max_selections`, `winners_count` = `max_selections`,
`tiebreak_rule` = settings default, `ballot_order` = `randomized_per_voter`,
`show_live_results` = true, `empty_ballot_allowed` = false. Slug validation:
`^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$` (2–100 chars), unique across all elections →
409 `DUPLICATE_SLUG`. `winners_count >= 1`, `max_selections >= 1`; winners ≤ max_selections is
not strictly required but recommended to validate. Audit `election_created`.

`PATCH /admin/elections/{election_id}` — partial update of the same fields (all optional;
`title`, `slug`, `description`, `welcome_message`, schedule, timezone, rules and
`show_live_results`). Slug unique check excluding self. Rules/roster/slug changes are only
allowed while state is `draft|configured|scheduled`; `title`, `description`,
`welcome_message`, schedule and `show_live_results` may also be updated in `open|paused|closed`
(never after `finalized`). Reject with 409 `ELECTION_LOCKED` when locked. Audit.

`DELETE /admin/elections/{election_id}` — only allowed when state is `draft|configured` and no
ballots exist; 409 `ELECTION_NOT_DELETABLE` otherwise. Cascades roster/candidates. Audit.

`POST /admin/elections/{election_id}/state`
```json
{ "action": "configure" | "schedule" | "open" | "pause" | "resume" | "close" | "finalize" }
```
→ `{ "message": "...", "election": AdminElection }`.
Transition rules:
- `configure`: DRAFT → CONFIGURED; requires ≥1 candidate and ≥1 voter.
- `schedule`: DRAFT|CONFIGURED → SCHEDULED; requires both schedule datetimes, close > open,
  open in the future.
- `open`: DRAFT|CONFIGURED|SCHEDULED → OPEN; requires ≥1 candidate and ≥1 active voter.
- `pause`: OPEN → PAUSED.
- `resume`: PAUSED → OPEN.
- `close`: OPEN|PAUSED → CLOSED.
- `finalize`: CLOSED → FINALIZED; computes final results and stores
  `finalized_at` + `finalized_hash = SHA256(canonical JSON of final results)`.
- Repeating an action that is already satisfied should be idempotent (return 200 with current
  state + message) where reasonable; invalid transitions → 409 `INVALID_STATE_TRANSITION`.
- Before applying, call `sync_scheduled_state(session, election)` (from
  `app.services.election_state`) so time-based SCHEDULED→OPEN and
  OPEN/PAUSED→CLOSED transitions happen. Commit before/after scoring if needed.
- Audit each transition (`election_opened`, `election_paused`, `election_closed`,
  `election_finalized`, …). For `finalize`, include the final hash in the audit payload.

`POST /admin/elections/{election_id}/display-token`
→ creates a new `DisplayToken` (label default "سالن نمایش", created_by = admin email),
revokes any previous active tokens for that election, sets
`election.display_token_hash` to the SHA-256 hash, audit `display_token_generated`.
Response:
```json
{ "token": "<plain token, shown once>", "election_id": "...", "slug": "...", "label": "سالن نمایش", "created_at": "..." }
```
`GET /admin/elections/{election_id}/display-token` → `{ "active": boolean, "label": string|null, "created_at": string|null }` (never returns the token).

### 1.5 Candidates

- `GET /admin/elections/{election_id}/candidates` → `AdminCandidate[]` ordered by display_order, created_at.
- `POST /admin/elections/{election_id}/candidates` body `{ "name": "...", "description": "...", "photo_path": null, "display_order": null }` → 201 `AdminCandidate`. Allowed only while state `draft|configured|scheduled`; else 409 `ELECTION_LOCKED`. If display_order is null use max+1. Audit.
- `PATCH /admin/candidates/{candidate_id}` body any of `{name, description, photo_path, display_order}` → `AdminCandidate`; same lock.
- `DELETE /admin/candidates/{candidate_id}` → `{ "message": "..." }`; same lock; refuse if any `BallotSelection` references the candidate (409 `CANDIDATE_IN_USE`) to preserve cast ballots.
- `POST /admin/elections/{election_id}/candidates/reorder` body `{ "candidate_ids": ["...", "..."] }` — must be a permutation of all candidate ids of the election; sets display_order 0..n-1; returns `AdminCandidate[]`; same lock.
- Audit create/update/delete/reorder.

### 1.6 Voters

- `GET /admin/elections/{election_id}/voters` query: `search`, `status` (`active`|`blocked`), `voted` (`true`|`false`), `page` (default 1), `page_size` (default 20, max 100).
  Response: `{ "items": AdminVoter[], "total": number, "page": number, "page_size": number }`.
  Search matches display_name, mobile_normalized and `extra_json->>'national_code'`
  (case-insensitive for names). Order by created_at, display_name.
- `POST /admin/elections/{election_id}/voters` body `{ "display_name": "...", "mobile": "0912...", "national_code": "1234567890"?, "weight": 150 }` → 201 `AdminVoter`. Normalize mobile with `normalize_iranian_mobile`; invalid → 400 `INVALID_MOBILE`; duplicate in election → 409 `DUPLICATE_MOBILE`. Store national_code in `extra_json["national_code"]`. Create the `VoterParticipation` row (state NOT_STARTED) if missing. Allowed while state is `draft|configured|scheduled|open|paused` (late additions while open are allowed and audited as `voter_late_added`; store status ACTIVE). Not allowed when closed/finalized (409 `ELECTION_LOCKED`). Audit.
- `PATCH /admin/voters/{voter_id}` body any of `{display_name, national_code, weight, status}`; status values `active|blocked`. Allowed only while state `draft|configured|scheduled`; else 409 `ELECTION_LOCKED`. If setting blocked, revoke that voter's active sessions (`VoterSession.revoked_at`). Audit.
- `DELETE /admin/voters/{voter_id}` — only while `draft|configured|scheduled` and the voter has no SUBMITTED participation; else 409 (`ELECTION_LOCKED` / `VOTER_ALREADY_VOTED`). Audit.
- `POST /admin/elections/{election_id}/voters/import` — **multipart/form-data** field `file`
  (`.xlsx`, `.xls` not required, and `.csv` optional). Columns recognised by header (Persian or
  English): `display_name`/`نام`/`نام نمایشی`, `mobile`/`موبایل`/`شماره موبایل`, `weight`/`وزن`,
  `national_code`/`کد ملی`. If no recognised header row, assume column order
  [national_code, mobile, display_name, weight]. For each row: validate mobile/weight; skip
  duplicates (same election) and report them. Only allowed before OPEN (same lock as add?
  allow while `draft|configured|scheduled`; open → 409 `ELECTION_LOCKED`). Response:
  `{ "created": number, "skipped": number, "errors": [{"row": number, "message": "..."}] }`.
  Audit `voters_imported` with counts.
- `GET /admin/elections/{election_id}/voters/export.xlsx` → xlsx binary (same data as
  participation export; see exports). Audit.

### 1.7 Results & exports

- `GET /admin/elections/{election_id}/results/live` → the same `LiveResults` shape used by the
  display endpoint (see §2) plus `winners_count` and `show_live_results`. Tokens are not
  required for admin.
- `GET /admin/elections/{election_id}/exports/results.xlsx` → `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`; use `export_results_excel(election_id)` in `services/exports.py`.
- `GET /admin/elections/{election_id}/exports/participation.xlsx` → xlsx; add `export_participation_excel(election_id)` to `services/exports.py` (one row per voter: display name, mobile, national code, weight, participation state, submitted date, voted yes/no; RTL sheet).
- `GET /admin/elections/{election_id}/exports/audit.xlsx` → xlsx; add `export_audit_excel(election_id)` listing audit logs (created_at, actor, event_type, payload) for that election (plus global admin events if useful).
- Each of these downloads logs an `export_generated` audit event with payload `{type, format:"xlsx", filename, size_bytes}`.
- `GET /admin/elections/{election_id}/exports/history` → `{ "items": ExportRecord[] }` where
  `ExportRecord = { id, type, format, filename, created_at, created_by }`, newest first, derived from those audit events. Frontend re-generates the download on demand via the same endpoints; files are not stored.
- Never allow path traversal; filenames like `results-{slug}.xlsx`.

### 1.8 Settings / organization

- `GET /admin/settings` → `{ "organization": { "id": "...", "name": "...", "slug": "...", "settings_json": {...} }, "admin": AdminUserDTO }`
- `PATCH /admin/settings` body `{ "organization_name"?: string, "settings_json"?: object }` —
  organization name non-empty; shallow-merge settings_json into existing. Audit
  `settings_changed`. Return the same shape as GET. Only allow orgs the admin belongs to (a
  superadmin may pass `organization_id`? keep simple: own org only).
- `POST /admin/auth/change-password` as in §1.1.

### 1.9 Audit helper

Add `backend/app/services/audit_log.py` with something like:
```python
async def log_audit_event(session, *, election_id, actor_type, actor_id, event_type, payload=None) -> None
```
It inserts an `AuditLog` with a hash chain (`prev_hash` = most recent row's hash or 64 zeros;
hash = SHA-256 of canonical prev_hash + event_type + payload + created_at). Same session as the
mutation so it commits atomically. Keep it best-effort-safe but failing audit insertion should
normally fail the action. Call it from the admin actions listed above.

---

## 2. Display API (`/api/v1/display`)

`backend/app/api/v1/display.py` is included with prefix `/display`; the router inside must
**not** repeat the prefix. Existing `/display/health` should stay reachable.

`GET /display/resolve?token=<plain token>`
→ `{ "election_id": "...", "election_slug": "...", "election_title": "...", "state": "open|scheduled|..." }`
Validates plain token against active (not revoked/expired) `DisplayToken` hashes, or the legacy
`election.display_token_hash`. Invalid → 404 `{"code": "INVALID_DISPLAY_TOKEN", "message": "توکن نمایش نامعتبر یا منقضی شده است"}`. Do not use 401 (the frontend 401 interceptor would redirect).

`GET /display/elections/{election_slug}/results/live?token=<plain token>`
→ `LiveResults`:
```ts
{
  election: { id: string; title: string; state: ElectionState; maxSelections: number; winnersCount: number };
  results: { candidateId: string; candidateName: string; score: number; voteCount: number; rank: number; isWinner: boolean }[];
  totalVotes: number;        // submitted voters (participation state SUBMITTED)
  totalVoters: number;
  participationRate: number; // 0..100 (one decimal)
  lastUpdated: string;       // ISO
  snapshotId: string|null;   // finalized_hash if finalized else null
  showLiveResults: boolean;
}
```
Token must belong to the same election and be active; invalid → 404 `INVALID_DISPLAY_TOKEN`.
Compute scores with `compute_scores` (weighted score, voter_count). `isWinner` = rank <=
winners_count. Before computing, call `sync_scheduled_state(session, election)` and commit if it
changed. Return results in all states (display decides when to show); include `showLiveResults`.
No voter PII.

---

## 3. Voter/public API touch-ups (Lead owns)

- `GET /api/v1/elections/{slug}/status` will additionally return `max_selections`,
  `candidates_count`, `voters_count`, `welcome_message`, `total_voted`, `total_voters` and a
  `voter_participation` object when the request carries a valid voter session cookie:
  `{state, has_draft, draft_candidate_count, already_voted, submitted_date}` (else null).
- `POST .../auth/request-otp` response may additionally include `dev_code` (string) **only when
  `APP_ENV=development` and `SMS_PROVIDER=mock`**, for local testing. Frontends may show it in
  the OTP screen; production responses must never contain it.
- Existing voter flow paths remain: `/auth/request-otp`, `/auth/verify-otp`, `/me`, `/candidates`,
  `/draft` (GET/POST), `/ballots/finalize`, `/receipts/verify`.

---

## 4. Frontend wiring requirements (summary)

Admin (`frontend/admin/src/**`, own `api.ts`, do not edit `frontend/shared`):
- Real login via API (keep TOTP second step only when backend returns `TOTP_REQUIRED`/`requires_totp`),
  auth guard in layout, logout button, show current admin email. Remove demo credentials and
  hardcoded `123456`; show dev credentials only under `import.meta.env.DEV`.
- Dashboard stats + recent elections from real API.
- Elections list real data, filters, delete, and state actions (open/pause/resume/close/finalize),
  display-token generate + show link/token once, links to candidates/voters/wizard.
- Wizard create/edit via API, real schedule/datetime handling, fields for max selections +
  winners count, show live results, empty ballot; lock/disable editing when not allowed.
- Candidates CRUD + reorder + election selector from API.
- Voters list/search/filter/pagination, add/edit/block/delete, xlsx import upload, xlsx export
  download, election selector. Respect locks.
- Exports: choose election/type, only XLSX; real download via axios blob + object URL; history
  from API. Do not offer PDF (not implemented).
- Settings: real org info + save (organization name/settings_json), admin profile, change-password,
  logout; remove fake unsupported tabs/inputs.
- Use the shared `api` default export (axios with credentials + CSRF header) and shared
  components; catch errors and toast `detail.message`. Query hooks with React Query invalidation.
  TypeScript must compile (`npm run typecheck` and `npm run build:admin` where possible).

Display (`frontend/display/src/**`, own `api.ts`):
- Entry uses `/display/resolve` to validate the token and navigate to results (or waiting) with
  the token; remove the fake demo token/button.
- Results use `/display/elections/{slug}/results/live?token=...` (poll every 5–10s), map fields
  to the existing UI, handle invalid token/errors, show correct connection state. Keep the admin
  one-click link `{origin}/display/results/{slug}/{token}` working; when state is
  scheduled/paused/draft, show a waiting view or route through waiting while preserving the token.
- Waiting uses real public status and redirects to results when open/closed/finalized (preserve token).
- React to election state changes (open/closed/finalized) without manual refresh.

Voter (`frontend/voter/src/**`, do not edit shared):
- Show `dev_code` from request-otp (stored in sessionStorage, incl. resends) on the OTP screen
  only in dev; use the shared mutation for resend. Keep the rest of the flow working.
- Verify the full flow via the API/browser: request OTP → verify → candidates → draft → review →
  finalize → success/receipt → receipt verification.

---

## 5. Seed / runtime notes (Lead owns)

- Dev compose: `frontend-voter` 5173, `frontend-admin` 5174, `frontend-display` 5175, backend
  8000, Caddy `http://localhost` (voter `/voter/`, admin `/admin/`, display `/display/`).
- Backend has `--reload`; Vite containers do **not** reliably hot-reload host edits — restart the
  affected frontend container after changes (`docker restart hishot-frontend-admin` etc.).
- DB enum columns store enum **names** (`DRAFT`, `OPEN`, …), not lowercase values.
- Election schedule auto transitions are centralized in `app/services/election_state.py`
  (`sync_scheduled_state`), owned by Lead; admin/display endpoints must call it.
