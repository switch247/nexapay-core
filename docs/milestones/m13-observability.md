# M13 — Observability hardening

**Status:** gate passed · **Date:** 2026-05-26

## Scope delivered

- **Structured JSON logging.** `libs/common/src/logging/logger.ts` provides a
  `NexaLogger` service emitting one JSON object per line on stdout with
  `timestamp`, `level`, `service`, `message` and request-scoped context.
  Secrets and PII are redacted automatically (`password`, `secret`, `token`,
  `authorization`, `cookie`, etc.); connection strings and raw SQL are dropped.
  Log level is driven by `LOG_LEVEL` (default `info`).
- **Correlation IDs and distributed tracing.** `libs/common/src/tracing/tracer.ts`
  provides a `Tracer` with `traceId`/`spanId`/`parentSpanId` span context,
  start/end timing, attributes, and an in-memory span exporter. `TracingMiddleware`
  creates a span per HTTP request, extracts `X-Trace-Id`/`X-Span-Id` from
  incoming headers for cross-service trace propagation, and sets the headers on
  the response for downstream calls.
- **Prometheus metrics.** `libs/common/src/metrics/registry.ts` implements a
  dependency-free OpenMetrics text-format registry with counters, gauges and
  histograms. `MetricsService` pre-registers platform metrics:
  `http_requests_total`, `http_request_duration_ms`, `payments_total`,
  `payment_amount_minor_units`, `ledger_postings_total`, `ledger_errors_total`,
  `bank_errors_total`, `outbox_lag`, `outbox_published_total`,
  `outbox_failed_total`, `consumer_lag`, `consumer_processed_total`,
  `consumer_dlq_total`. `GET /metrics` serves the scrape endpoint.
- **Readiness checks.** `libs/common/src/health/registry.ts` provides a
  `HealthCheckRegistry` where each service registers dependency checks
  (Mongo, Redis, MySQL, Kafka). `GET /health` now returns overall status
  (`ok`/`degraded`/`down`) plus per-check results with latency; a `down`
  dependency yields HTTP 503.
- **Middleware wiring.** Every service's `main.ts` installs structured
  logging, tracing middleware and metrics middleware, and registers its own
  readiness checks.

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

## Properties asserted by tests

- Health endpoint returns `ok` when all dependencies are reachable and `down`
  when any is unreachable, with per-check latency and error details.
- Log records are valid JSON with redacted secrets (`[REDACTED]`).
- Trace spans carry `traceId`, `spanId`, `parentSpanId`, name, attributes and
  duration; child spans link to parents.
- Metrics endpoint returns OpenMetrics text format with `nexapay_`-prefixed
  metrics tagged by `service` and `environment`.
- All four services boot with tracing and metrics middleware installed.

## Design notes and trade-offs

- **No external observability dependencies.** The registry, tracer and logger
  are implemented without `prom-client`, `@opentelemetry` or `pino` so the
  sandbox boots with zero additional packages. Production can swap in real
  implementations behind the same ports.
- **In-memory span store.** Traces are kept in memory (capped at 1,000 spans)
  and logged as JSON. An OTLP exporter can be added behind `SpanExporter`.
- **Metrics labels are global only.** Per-metric dimensions (`service`,
  `environment`) are applied at registry creation; finer label sets can be
  added when cardinality is understood.
- **Readiness checks are opt-in per service.** Each service registers only the
  dependencies it actually uses (gateway: Mongo/Redis/Kafka; worker:
  Mongo/Kafka; ledger: MySQL; simulator: none).

## Known gaps (intentional)

- No log shipping or remote write for metrics; those are infrastructure
  concerns (Loki, Prometheus, etc.) addressed in M14/M15.
- No OpenTelemetry SDK integration; the custom tracer is a sandbox substitute.
- No distributed tracing UI; spans are available via JSON logs or the in-memory
  exporter for tests.
- No alerting rules or dashboards yet; M15/CI will define them.

## Milestone series status

M1–M13 are complete and tagged. The platform is now observable: structured
logs, distributed traces, Prometheus metrics and readiness checks are wired
into every service. The remaining work (containerization, CI/CD and
deployment) is tracked outside this repository's public docs.
