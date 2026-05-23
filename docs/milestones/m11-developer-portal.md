# M11 — Developer portal and sandbox

**Status:** gate passed · **Date:** 2026-05-23

## Scope delivered

- **Sandbox (TEST) vs production (LIVE) payment environments.** Payments now
  carry an `environment` field (`TEST` or `LIVE`). Idempotency keys, ledger
  postings, outbox events and API keys are all scoped by environment, so a
  sandbox merchant can safely test without touching production data. The
  worker's payment-event parser accepts an optional `environment` on the event
  payload; events without it default to LIVE for backward compatibility.
- **Cursor pagination.** `encodeCursor` / `decodeCursor` in
  `libs/contracts/src/pagination/pagination.ts` provide opaque, base64url-safe
  cursors keyed on `(createdAt, id)` so rows created in the same millisecond
  still order deterministically. The gateway's `Pagination` port and
  `parsePageRequest` helper wire it into HTTP query parameters. Payments and
  API keys both support cursor-based listing.
- **Developer portal HTTP surface.** JWT-authenticated (session-based, not
  API-key) endpoints under `/api/v1/portal/`:
  - `GET /portal/payments` — list a merchant's payments with cursor
    pagination, scoped by environment
  - `GET /portal/payments/:paymentId` — payment detail
  - `GET/POST/DELETE /portal/webhooks` — register, list and delete webhook
    endpoints through the worker's internal surface
  - `POST /portal/webhooks/:webhookId/rotate-secret` — rotate a webhook
    signing secret
  - `GET /portal/webhook-deliveries` — list webhook deliveries with cursor
    pagination
  - `POST /portal/webhook-deliveries/:deliveryId/replay` — replay a failed
    delivery
  - `POST /portal/sandbox/reset` — re-seed the mock bank simulator and clear
    chaos (sandbox/TEST mode only)
  All sensitive portal operations require a recent TOTP step-up
  (`@RequireTwoFactor()`) and the `MERCHANT_OWNER` role.
- **Worker webhook HTTP client.** `WorkerWebhookHttpClient` implements the
  `WorkerWebhookClient` port, calling the bank-worker's internal webhook
  endpoints over HTTP. The worker surface is unauthenticated and must not be
  exposed publicly.
- **Sandbox simulator client.** `MockBankSimulatorClient` implements the
  `SandboxSimulator` port, calling the mock bank's `/api/v1/mock-bank/reset`
  endpoint.
- **New domain errors.** `UPSTREAM_UNAVAILABLE` (503) for when an internal
  service (worker, simulator) cannot be reached.
- **New env keys.** `WORKER_HTTP_URL` and `WORKER_TIMEOUT_MS` for the gateway's
  calls to the bank worker.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun run typecheck` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 49 suites / 271 tests passed |
| Build (4 apps + proto) | `bun run build` | all four emitted, proto copied |
| Gateway e2e | `bun run test:e2e:gateway` | 8 suites / 62 tests passed |
| Ledger e2e | `bun run test:e2e:ledger` | 3 suites / 21 tests passed |
| Worker e2e | `bun run test:e2e:worker` | 3 suites / 16 tests passed |
| SOAP e2e | `bun run test:e2e:soap` | 2 suites / 13 tests passed |
| Full e2e | `bun run test:e2e` | 16 suites / 112 tests passed |

## Properties asserted by tests

- Payments are scoped by `environment` (TEST/LIVE); idempotency keys are
  unique per `(merchantId, environment, idempotencyKey)`.
- Cursor pagination returns a `nextCursor` when more results exist; decoding a
  malformed cursor yields a 400.
- Portal payment list/detail require JWT authentication and are tenant-scoped.
- Portal webhook management requires TOTP step-up and `MERCHANT_OWNER` role.
- Webhook register returns a secret that is returned once and never stored by
  the gateway.
- Sandbox reset calls the mock bank simulator's reset endpoint.
- The worker's payment-event parser accepts an optional `environment` field
  and defaults to LIVE when absent.
- `UPSTREAM_UNAVAILABLE` maps to HTTP 503.

## Design notes and trade-offs

- **Portal uses JWT sessions, not API keys.** The payments API remains
  machine-to-machine (API key) while the portal is for browser-based merchant
  users (session + TOTP). This keeps browser sessions out of the money path.
- **Environment defaults to TEST in the portal.** Portal users see sandbox
  payments by default; they can opt in to LIVE with an `environment=LIVE`
  query parameter.
- **Worker surface stays internal.** The portal calls the bank-worker's
  unauthenticated webhook endpoints through `WorkerWebhookHttpClient`. This
  surface must not be exposed to the public internet.
- **Cursor pagination uses `(createdAt, id)` ordering.** This is deterministic
  even when multiple rows share the same timestamp, avoiding skipped or
  duplicated rows across pages.
- **Sandbox reset is gated behind TOTP step-up.** Resetting the mock bank
  affects all sandbox data, so it requires the same protection as other
  sensitive operations.

## Known gaps (intentional)

- No OpenAPI document yet; M15/CI or a later milestone will add it.
- The portal is a JSON API only; no server-rendered HTML views. A static
  frontend can consume these endpoints.
- Webhook delivery listing in the portal uses cursor pagination, but the
  worker's underlying `listDeliveries` returns an opaque cursor that the
  gateway re-encodes.
- No per-merchant sandbox data seeding beyond the mock bank's default accounts.
- The `MockBankSimulatorClient` reads `BANK_SOAP_URL` and strips the
  `/bank/soap` path to derive the base URL; if the simulator is on a different
  host than the SOAP endpoint, a dedicated `SANDBOX_BASE_URL` key may be
  needed.

## Milestone series status

M1–M11 are complete and tagged. The platform now has a developer portal with
sandbox/test and live payment environments, cursor pagination, webhook
management through the worker, and a sandbox reset control. The remaining work
(reconciliation, observability, containerization, CI/CD and deployment) is
tracked outside this repository's public docs.
