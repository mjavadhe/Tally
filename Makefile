# HiShot Tally — Makefile
# Common development and deployment commands

.PHONY: help dev up down logs restart test test-backend test-frontend test-load test-e2e test-security lint format typecheck migrate seed clean build prod-up prod-down prod-logs prod-admin backup restore

# Default target
help:
	@echo "HiShot Tally — Available commands:"
	@echo ""
	@echo "  Development:"
	@echo "    make dev           Start all services in development mode"
	@echo "    make up            Start services (detached)"
	@echo "    make down          Stop all services"
	@echo "    make logs          View logs (all services)"
	@echo "    make logs-backend  View backend logs"
	@echo "    make logs-frontend View frontend logs"
	@echo "    make restart       Restart all services"
	@echo "    make shell-backend Open backend shell"
	@echo "    make shell-db      Open PostgreSQL shell"
	@echo "    make shell-redis   Open Redis shell"
	@echo ""
	@echo "  Database:"
	@echo "    make migrate       Run database migrations"
	@echo "    make migrate-create NAME=<name>  Create new migration"
	@echo "    make seed          Seed development data"
	@echo "    make db-reset      Reset database (DROP ALL DATA)"
	@echo ""
	@echo "  Testing:"
	@echo "    make test          Run all tests (backend + frontend + e2e)"
	@echo "    make test-backend  Run backend unit/integration tests"
	@echo "    make test-frontend Run frontend unit tests"
	@echo "    make test-e2e      Run Playwright E2E tests"
	@echo "    make test-load     Run k6 load tests"
	@echo "    make test-security Run security scans"
	@echo ""
	@echo "  Code Quality:"
	@echo "    make lint          Run all linters"
	@echo "    make format        Format code (ruff, prettier)"
	@echo "    make typecheck     Run type checkers (mypy, tsc)"
	@echo ""
	@echo "  Build & Deploy:"
	@echo "    make build         Build all Docker images"
	@echo "    make prod-up       Build + start production stack (needs .env.prod)"
	@echo "    make prod-down     Stop production stack"
	@echo "    make prod-logs     Follow production logs"
	@echo "    make prod-admin    Create an organization + admin user"
	@echo "    make backup        Run database backup"
	@echo "    make restore FILE=<backup_file>  Restore database"
	@echo ""
	@echo "  Utilities:"
	@echo "    make simulate      Run election simulation"
	@echo "    make verify        Verify election results independently"
	@echo "    make clean         Clean build artifacts and caches"

# -----------------------------------------------------------------------------
# Development
# -----------------------------------------------------------------------------
dev:
	docker compose -f infra/docker/docker-compose.yml up --build

up:
	docker compose -f infra/docker/docker-compose.yml up -d --build

down:
	docker compose -f infra/docker/docker-compose.yml down

logs:
	docker compose -f infra/docker/docker-compose.yml logs -f

logs-backend:
	docker compose -f infra/docker/docker-compose.yml logs -f backend

logs-frontend:
	docker compose -f infra/docker/docker-compose.yml logs -f frontend

restart:
	docker compose -f infra/docker/docker-compose.yml restart

shell-backend:
	docker compose -f infra/docker/docker-compose.yml exec backend bash

shell-db:
	docker compose -f infra/docker/docker-compose.yml exec db psql -U hishot -d hishot_tally

shell-redis:
	docker compose -f infra/docker/docker-compose.yml exec redis redis-cli

# -----------------------------------------------------------------------------
# Database
# -----------------------------------------------------------------------------
migrate:
	docker compose -f infra/docker/docker-compose.yml exec backend alembic upgrade head

migrate-create:
	@test -n "$(NAME)" || (echo "Usage: make migrate-create NAME=<migration_name>"; exit 1)
	docker compose -f infra/docker/docker-compose.yml exec backend alembic revision --autogenerate -m "$(NAME)"

seed:
	docker compose -f infra/docker/docker-compose.yml exec backend python scripts/seed_dev_data.py

db-reset:
	docker compose -f infra/docker/docker-compose.yml exec backend python -c "
from app.core.database import Base, engine
import asyncio
async def drop_all():
	async with engine.begin() as conn:
		await conn.run_sync(Base.metadata.drop_all)
asyncio.run(drop_all())
"
	$(MAKE) migrate
	$(MAKE) seed

# -----------------------------------------------------------------------------
# Testing
# -----------------------------------------------------------------------------
test: test-backend test-frontend test-e2e

test-backend:
	docker compose -f infra/docker/docker-compose.yml exec backend pytest -v --cov=app --cov-report=term-missing

test-frontend:
	docker compose -f infra/docker/docker-compose.yml exec frontend npm run test

test-e2e:
	docker compose -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from e2e e2e

test-load:
	docker compose -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.load.yml up --build --abort-on-container-exit --exit-code-from k6 k6

test-security:
	docker compose -f infra/docker/docker-compose.yml exec backend bash -c "bandit -r app/ -f json -o /tmp/bandit-report.json || true"
	docker compose -f infra/docker/docker-compose.yml exec backend bash -c "pip-audit --format=json --output=/tmp/pip-audit-report.json || true"
	docker compose -f infra/docker/docker-compose.yml exec frontend npm audit --json > /tmp/npm-audit-report.json 2>&1 || true
	docker run --rm -v $(PWD):/workspace aquasec/trivy:latest fs --format json --output /tmp/trivy-report.json /workspace 2>&1 || true
	@echo "Security reports in /tmp/*-report.json"

# -----------------------------------------------------------------------------
# Code Quality
# -----------------------------------------------------------------------------
lint:
	docker compose -f infra/docker/docker-compose.yml exec backend ruff check app/
	docker compose -f infra/docker/docker-compose.yml exec frontend npm run lint

format:
	docker compose -f infra/docker/docker-compose.yml exec backend ruff check --fix app/
	docker compose -f infra/docker/docker-compose.yml exec backend ruff format app/
	docker compose -f infra/docker/docker-compose.yml exec frontend npm run format

typecheck:
	docker compose -f infra/docker/docker-compose.yml exec backend mypy app/
	docker compose -f infra/docker/docker-compose.yml exec frontend npm run typecheck

# -----------------------------------------------------------------------------
# Build & Deploy
# -----------------------------------------------------------------------------
build:
	docker compose -f infra/docker/docker-compose.yml build

# Production uses a self-contained compose file (NOT combined with the dev
# one). Copy infra/docker/.env.prod.example to infra/docker/.env.prod first.
PROD_COMPOSE = docker compose --env-file infra/docker/.env.prod -f infra/docker/docker-compose.prod.yml

prod-up:
	$(PROD_COMPOSE) up -d --build

prod-down:
	$(PROD_COMPOSE) down

prod-logs:
	$(PROD_COMPOSE) logs -f

prod-admin:
	$(PROD_COMPOSE) exec backend python scripts/create_admin.py

# pg_dump custom-format backup written to ./backups on the host.
backup:
	@mkdir -p backups
	@docker compose -f infra/docker/docker-compose.yml exec -T db \
		pg_dump -U hishot -d hishot_tally -Fc > backups/hishot_$$(date +%Y%m%d_%H%M%S).dump
	@echo "Backup written under ./backups"

restore:
	@test -n "$(FILE)" || (echo "Usage: make restore FILE=<backup_file>"; exit 1)
	docker compose -f infra/docker/docker-compose.yml exec -T db \
		pg_restore -U hishot -d hishot_tally --clean --if-exists < $(FILE)

# -----------------------------------------------------------------------------
# Utilities
# -----------------------------------------------------------------------------
simulate:
	docker compose -f infra/docker/docker-compose.yml exec backend python scripts/simulate_election.py

verify:
	docker compose -f infra/docker/docker-compose.yml exec backend python scripts/verify_results.py

clean:
	docker compose -f infra/docker/docker-compose.yml down -v --remove-orphans
	rm -rf backend/.pytest_cache backend/.mypy_cache backend/.ruff_cache backend/htmlcov
	rm -rf frontend/node_modules frontend/dist frontend/.vite
	rm -rf tests/playwright-report tests/lighthouse-report
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
	find . -type f -name "*.pyc" -delete 2>/dev/null || true