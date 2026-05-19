# M5 — Payload encryption, HTTP hardening, rate limits

**Status:** gate passed · **Date:** 2026-11-19

## Scope delivered

- **Edge hardening on every HTTP service.** `configureApp` now owns the whole
  request pipeline: `helmet` security headers, explicit CORS allow-list with
  credentials and exposed rate-limit headers, JSON/urlencoded body parsers with
  a configurable limit, `x-powered-by` removal, optional `trust proxy`, the
  global `api/v1` prefix and the whitelisting `ValidationPipe`. All four
  applications are created with `{ bodyParser: false }` and call the same helper,
  so bootstrap and tests cannot drift.
- **Distributed rate limiting.** A Redis fixed-window counter (`INCR` +
  `PEXPIRE` in one atomic Lua script) is exposed through the `RateLimiter` port.
  `RateLimitGuard` resolves one of three environment-driven profiles:
  `default`, `auth` (register/login/2FA/refresh/logout) and `machine`
  (`X-Api-Key` surface). Buckets are scoped to the authenticated user, the API
  key, or the client IP, and responses carry `RateLimit-Limit`,
  `RateLimit-Remaining`, `RateLimit-Reset`; rejections are `429` with
  `Retry-After` and code `RATE_LIMITED`. Health probes opt out via
  `@SkipRateLimit()`.
- **PII encryption at rest.** Emails are stored as a randomised AES-256-GCM
  envelope (`emailEncrypted`, `v1.<iv>.<tag>.<ciphertext>`) alongside a
  deterministic HMAC-SHA256 blind index in the existing `email` column. The
  blind index keeps the unique constraint and `findByEmail` lookups working
  without a schema migration, while the raw collection never contains the
  plaintext address.
- **Shared cipher primitive.** The old TOTP-only cipher was replaced by a
  reusable `AesGcmCipher` + `AesGcmPiiProtector`. TOTP seeds and PII use
  independent keys, so compromising one does not expose the other.
- **Production secret guard strengthened.** With `NODE_ENV=production` the
  service refuses to boot when a guarded secret is empty, still carries the
  `dev-only-` prefix, or equals the value shipped as a development default
  (JWT, API-key HMAC, TOTP, PII encryption, PII index).
- **Middleware error mapping.** Body-parser and CORS failures are `http-errors`
  instances, not Nest `HttpException`s. The exception filter now preserves their
  4xx status, so an oversized payload returns `413 PAYLOAD_TOO_LARGE` instead of
  a generic `500`.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 22 suites / 117 tests passed |
| Build (4 apps) | `bun run build` | all four emitted |
| Gateway e2e | `bun run test:e2e:gateway` | 6 suites / 51 tests passed |
| Ledger / worker / SOAP e2e | `bun run test:e2e:ledger` etc. | 1 suite / 1 test each passed |

## Security properties asserted by tests

- `helmet` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options`,
  `Content-Security-Policy` and HSTS; `X-Powered-By` is absent.
- An allowed origin receives `Access-Control-Allow-Origin` plus
  `Access-Control-Allow-Credentials: true`; an unknown origin receives no CORS
  headers. Preflight succeeds with `204`.
- A body above `BODY_LIMIT` returns `413` with a stable `PAYLOAD_TOO_LARGE`
  code.
- Registered users and merchants store `email` as a 64-character hex blind
  index and `emailEncrypted` as a `v1.` envelope; the serialised documents do
  not contain the plaintext address, yet password login still succeeds through
  the index.
- The 16th login attempt in a window returns `429` with `Retry-After`; the first
  15 responses advertise the `auth` profile limit of 15 and a decreasing
  remaining count.
- Twenty consecutive `/health` probes are never throttled.
- Unit coverage: encryption round-trip, random IV, tamper rejection, wrong-key
  rejection, deterministic index, guard profiles, bucket scoping, header
  emission, fail-open on Redis failure, and production secret rejection.

## Design notes and trade-offs

- **Fail open on Redis outage.** If the limiter throws, the guard logs a warning
  and allows the request. Availability of the payment edge is preferred over a
  platform-wide outage; the warning is the signal to alert on.
- **Fixed window, not sliding.** Simplicity and one round-trip per request. A
  burst at a window boundary can briefly reach ~2× the configured rate, which is
  acceptable for abuse damping and documented for operators.
- **Hashed bucket keys.** The Redis key is `ratelimit:<sha256(route:subject)>`,
  so user ids, key ids and IPs are not readable in `SCAN`/`MONITOR` output.
- **No migration required.** Because the existing `email` unique index now holds
  the deterministic blind index, old and new documents share the same constraint
  semantics. (This is a sandbox stack; production data would need a backfill
  script before switching the column meaning.)
- **Configuration over code.** Thresholds and windows are environment variables
  (`RATE_LIMIT_*`), so thresholds can be tightened during an incident without a
  redeploy of business logic.

## New environment variables

```
PII_ENCRYPTION_KEY          # 64 hex chars (32 bytes)
PII_INDEX_SECRET            # >= 32 chars, HMAC key for the blind index
CORS_ORIGINS                # comma-separated allow-list, empty disables CORS
TRUST_PROXY                 # true behind a load balancer
BODY_LIMIT                  # e.g. 128kb
RATE_LIMIT_{DEFAULT,AUTH,MACHINE}_POINTS
RATE_LIMIT_{DEFAULT,AUTH,MACHINE}_WINDOW_SECONDS
```

All are present in `.env.example` with safe local defaults and are rejected in
production when left at a shipped dev value.

## Known gaps (intentional)

- Rate limiting is per route + subject rather than a global budget; a client can
  spread load across many routes.
- No IP allow-list or per-key quota override yet.
- CORS is static configuration; there is no self-service portal setting.
- Key rotation for PII envelopes (re-encrypt with `v2`) is not implemented; the
  version prefix reserves the space for it.

## Milestone series status

M1–M5 are complete and tagged (`m01…`–`m05…`). Identity, sessions, 2FA, RBAC,
API keys and the hardened edge are in place; the next milestone introduces the
MySQL double-entry ledger core.
