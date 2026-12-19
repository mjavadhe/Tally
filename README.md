# HiShot Tally

Weighted online voting platform for physicians' assembly board elections: OTP voter login, weighted ballots, secret ballots, receipts, live hall display, exports and a full audit trail.

## Development quick start

Requirements: Docker Desktop (or Docker Engine + Compose plugin). Run everything from the repository root:

```bash
docker compose -f infra/docker/docker-compose.yml up -d --build
```

| App | URL |
|---|---|
| Voter app | http://localhost/voter/ |
| Admin panel | http://localhost/admin/ |
| Hall display | http://localhost/display/ |
| API docs (dev only) | http://localhost:8000/api/docs |
| Health | http://localhost/health |

Demo data is seeded automatically on first start (`scripts/seed_dev_data.py`):

- Organization: `test-physicians`
- Admin: `admin@test.local` / `TestPass123!` (also `election@test.local` / `TestPass123!`)
- Election: «انتخاب هیئت مدیره تست» — slug `test-election-001` (starts in **DRAFT**; open it from the admin panel before voting)
- 5 candidates and 10 test voters, mobiles `09123456789` … `09123456798`
- In development with `SMS_PROVIDER=mock`, the OTP is returned by the API as `dev_code` and shown on the OTP screen (it is also logged by the backend).

After editing frontend sources, restart the affected Vite container (`docker restart hishot-frontend-voter`, `-admin`, or `-display`) because the bind-mounted dev servers do not always hot-reload reliably. Backend runs with `--reload`.

Useful commands:

```bash
docker compose -f infra/docker/docker-compose.yml logs -f backend
docker compose -f infra/docker/docker-compose.yml exec backend pytest -q
docker restart hishot-frontend-voter
```

## Architecture

- **Backend**: FastAPI, SQLAlchemy 2.0 async, PostgreSQL 16, Redis 7
- **Frontend**: React 18 + TypeScript + Vite + Tailwind, three apps sharing `frontend/shared`
- **Reverse proxy**: Caddy (HTTP in development, automatic HTTPS in production)
- **Deployment**: Docker Compose on a single VPS; only Caddy exposes ports 80/443

```
backend/     FastAPI app, models, services, Alembic migrations
frontend/    voter, admin, display apps + shared components/hooks
infra/       Dev and production Compose files, Caddy configs
scripts/     seed_dev_data.py, create_admin.py, simulations/verification helpers
docs/        API contract and deployment guide
design/      Design tokens used by the shared stylesheet
```

## Production on a VPS

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for the full Persian runbook (server setup, production env, TLS, admin bootstrap, SMS test, backups, upgrades, security checklist).

Short version:

```bash
cp infra/docker/.env.prod.example infra/docker/.env.prod   # then edit domain, secrets, DB password, SMS credentials
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml up -d --build
docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml \
  exec backend python scripts/create_admin.py
```

Production is a **self-contained** Compose file (do not combine it with the development file). It is deployed as one public domain:

- `/admin/` — admin panel
- `/voter/` — voter app
- `/display/` — hall display (token-protected data; admin provides one-click links)
- `/api/v1/*` and `/health` — reverse-proxied to the FastAPI backend

The production frontend image (`frontend/Dockerfile.prod`) builds all three SPAs and bundles them with the production Caddyfile. API calls are same-origin (`/api/v1`).

Demo seed data is never loaded in production; create the organization/admin with `scripts/create_admin.py` and enter the real election through the admin UI. `SMS_PROVIDER=mock` is rejected when `APP_ENV=production` (a local-only override exists for prod-mode smoke tests, documented in the runbook).

## Key features

- Weighted voting with OTP login per voter; session-based access, no voter accounts/passwords
- Ballot secrecy: ballots are stored separately from voter identity; participation status is tracked without storing who voted for whom
- Receipt code per ballot plus public receipt verification
- Admin: election wizard, states (draft → configured → scheduled → open/paused → closed → finalized), candidate CRUD/reordering, voter roster CRUD and Excel/CSV import, live results, display tokens, Excel exports (results, participation, audit), audit log
- Live hall display with state-aware waiting screen and token-protected polling
- Persian/RTL UI, Jalali dates, Persian digits, bundled Vazirmatn font

## Known limitations

- PDF export is not offered; exports are Excel (`.xlsx`).
- TOTP enrollment UI is not implemented; TOTP is only required for admins that already have both a TOTP secret and enforcement enabled.
- The Celery worker is not required by the current request paths (SMS, scoring, and exports are performed inline); periodic Celery beat tasks are not part of the production stack.
- ESLint 9 config is missing, so `npm run lint` is not usable; TypeScript checking and builds are used instead.

## License

Proprietary — all rights reserved.
