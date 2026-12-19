# HiShot Tally Frontend — Multi-stage Dockerfile
# Targets: development, production

# =============================================================================
# Base Stage — Node with npm
# =============================================================================
FROM node:20-alpine AS base

WORKDIR /app

# =============================================================================
# Development Stage
# =============================================================================
FROM base AS development

ENV NODE_ENV=development

# Copy source code first
COPY frontend/ .

# Install dependencies (will be overridden by volume mount in docker-compose)
RUN npm install --ignore-scripts

EXPOSE 5173 5174 5175 6006

# =============================================================================
# Production Stage — Build only (served by Caddy/Nginx)
# =============================================================================
FROM base AS builder

ENV NODE_ENV=production

# Copy source code first
COPY frontend/ .

# Install dependencies
RUN npm install --ignore-scripts

# Build
RUN npm run build

# =============================================================================
# Production Stage — Nginx to serve static files
# =============================================================================
FROM nginx:alpine AS production

COPY --from=builder /app/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost/ || exit 1