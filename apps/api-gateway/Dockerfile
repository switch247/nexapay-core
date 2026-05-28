# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Stage 1: Builder — install deps and compile the gateway application.
# ---------------------------------------------------------------------------
FROM oven/bun:1.4.2 AS builder
WORKDIR /app

# Install dependencies (bun.lock is the binary lockfile used by this project).
COPY package.json bun.lock ./
RUN bun install

# Copy the monorepo source and build only the gateway application.
COPY . .
RUN bun run build:gateway

# ---------------------------------------------------------------------------
# Stage 2: Runner — minimal production image, non-root user, healthcheck.
# ---------------------------------------------------------------------------
FROM node:20-slim AS runner
WORKDIR /app

# Runtime packages for healthchecks.
RUN apt-get update \
    && apt-get install -y --no-recommends ca-certificates wget \
    && rm -rf /var/lib/apt/lists/*

# Non-root user for the application process.
RUN groupadd -r nexapay && useradd -r -g nexapay -s /sbin/nologin nexapay

# Compiled application and its dependencies from the builder stage.
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules

ENV NODE_ENV=production
ENV PORT=3000
ENV SERVICE_NAME=api-gateway

USER nexapay

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --retries=3 --start-period=15s \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

CMD ["node", "dist/apps/api-gateway/src/main.js"]
