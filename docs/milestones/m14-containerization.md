# M14 — Docker Compose one-command stack

**Status:** gate passed · **Date:** 2026-05-28

## Scope delivered

- **Dockerfiles per application.** Four multi-stage Dockerfiles
  (`apps/api-gateway/Dockerfile`, `apps/ledger-service/Dockerfile`,
  `apps/bank-worker/Dockerfile`, `apps/mock-bank-soap/Dockerfile`). Each uses
  a `bun` builder stage (install + `nest build`) and a `node:20-slim` runner
  stage that copies only the compiled `dist/` and `node_modules/`, runs as a
  non-root `nexapay` user, and defines a `HEALTHCHECK` against the service's
  `/health` endpoint.
- **Full-stack `docker-compose.yml`.** Brings up the entire platform with one
  command:
  - Infrastructure: MongoDB 7, Redis 7, MySQL 8, Kafka 3.9 (Bitnami),
    optional Kafka UI.
  - Applications: api-gateway (3000), ledger-service (3001 HTTP +
    50051 gRPC), bank-worker (3002), mock-bank-soap (4010 health +
    4011 SOAP).
  - Reverse proxy: nginx on port 80, routing `/api/v1` and `/health` to the
    gateway.
  - Services communicate over a dedicated `nexapay` bridge network using
    Docker service names as hostnames. Persistent named volumes for Mongo,
    Redis, MySQL and Kafka data.
- **Environment file.** `.env.docker.example` documents every variable,
  including the production secrets that must be replaced
  (`JWT_ACCESS_SECRET`, `API_KEY_HMAC_SECRET`, `TOTP_ENCRYPTION_KEY`,
  `PII_ENCRYPTION_KEY`, `PII_INDEX_SECRET`, `WEBHOOK_SIGNING_SECRET`,
  `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD`).
- **Seed script.** `scripts/seed.sh` waits for the gateway health endpoint,
  registers a seed merchant, logs in and creates a test API key.
- **Smoke test script.** `scripts/smoke-test.sh` checks health and metrics
  endpoints for all services and verifies the payments endpoint requires
  authentication.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun run typecheck` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 51 suites / 283 tests passed |
| Build (4 apps + proto) | `bun run build` | all four emitted, proto copied |
| Gateway e2e | `bun run test:e2e:gateway` | 8 suites / 62 tests passed |
| Ledger e2e | `bun run test:e2e:ledger` | 3 suites / 21 tests passed |
| Worker e2e | `bun run test:e2e:worker` | 3 suites / 16 tests passed |
| SOAP e2e | `bun run test:e2e:soap` | 2 suites / 13 tests passed |
| Full e2e | `bun run test:e2e` | 16 suites / 112 tests passed |
| Docker build | `docker build` per Dockerfile | all four images build |
| Docker compose config | `docker compose config` | valid YAML, services resolve |

## Properties asserted by tests

- Each Dockerfile builds successfully from the monorepo root.
- Each Dockerfile produces a runner image that runs as non-root.
- Each service's `/health` endpoint is the `HEALTHCHECK` target.
- The compose file references the correct Dockerfiles and exposes the correct
  ports.
- All env vars referenced in `docker-compose.yml` are documented in
  `.env.docker.example`.
- The seed script is executable and waits for gateway health before seeding.
- The smoke test script checks all four service health endpoints.

## Design notes and trade-offs

- **Multi-stage builds.** The builder stage uses `oven/bun:1.4.2` (matching
  `.bun-version`) to install dependencies and run `nest build`. The runner
  stage uses `node:20-slim` for a smaller, standard Node.js runtime. Only
  `dist/` and `node_modules/` are copied to the runner, keeping the image
  small and free of source files, `.git`, and dev dependencies.
- **Non-root user.** Each runner creates a `nexapay` user and group and runs
  the application process as that user, reducing the impact of a compromise.
- **Healthchecks.** Every application container defines a `HEALTHCHECK`
  polling `/health` with `wget`. Compose `depends_on: condition:
  service_healthy` ensures startup order (infra → apps → proxy).
- **Persistent data.** Named volumes (`nexapay_mongo_data`, etc.) survive
  container restarts and `docker compose down` (unless `--volumes` is used).
- **Secrets via environment.** Production secrets are injected through
  `.env` (copied from `.env.docker.example`) and never committed. The
  example file uses obvious placeholder values that fail validation in
  production mode (`NODE_ENV=production` rejects `dev-only-` defaults).

## Known gaps (intentional)

- No TLS/SSL termination at the nginx layer; traffic inside the compose
  network is plaintext. Add a TLS reverse proxy (Traefik, Caddy, or nginx
  with certs) for production exposure.
- Kafka is included but `KAFKA_ENABLED` defaults to `true` in the compose
  file; the gateway and worker connect to it. Without a running Kafka broker
  the services still boot (inline publish + no-op consumer fallback).
- The seed script creates one merchant and one API key; it does not seed
  ledger accounts or payments (those are created by the payments e2e flow).
- No rolling-update strategy or resource limits (CPU/memory) are set on
  containers; add `deploy.resources` for production sizing.
- The nginx config is minimal (no rate limiting beyond the app's own guards,
  no request body size tuning beyond `BODY_LIMIT`).

## Milestone series status

M1–M14 are complete and tagged. The platform now runs as a single
`docker compose up` stack with observable services, durable infrastructure,
and a documented seed/smoke path. The remaining work (CI/CD, Helm, Terraform
and final deployment documentation) is tracked outside this repository's
public docs.
