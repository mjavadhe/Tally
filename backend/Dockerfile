# HiShot Tally Backend — Multi-stage Dockerfile
# Targets: development, production

# =============================================================================
# Base Stage — Common dependencies
# =============================================================================
FROM python:3.12 AS base

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Install system dependencies (python:3.12 has build tools pre-installed)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev \
    libmagic1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# =============================================================================
# Development Stage
# =============================================================================
FROM base AS development

ENV APP_ENV=development \
    APP_DEBUG=true

# Install dependencies directly from pyproject.toml
COPY backend/pyproject.toml ./pyproject.toml
RUN pip install --no-cache-dir -e ".[dev]"

# Install pre-commit
RUN pip install --no-cache-dir pre-commit

# Copy source code (will be overridden by volume mount in docker-compose)
COPY backend/ .

# Create non-root user
RUN groupadd -r appuser && useradd -r -g appuser appuser && \
    chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

# =============================================================================
# Production Stage
# =============================================================================
FROM base AS production

ENV APP_ENV=production \
    APP_DEBUG=false

# Install only production dependencies
COPY backend/pyproject.toml ./pyproject.toml
RUN pip install --no-cache-dir -e .

# Copy source code
COPY backend/ .

# Operational scripts (create_admin.py, etc.) are needed in production too.
COPY scripts/ ./scripts/

# Create non-root user
RUN groupadd -r appuser && useradd -r -g appuser appuser && \
    chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1