# M2 — Mongo identity model, password auth, rotating sessions

**Status:** gate passed · **Date:** 2026-11-19

## Scope delivered

- **Domain core (framework-free).** `Merchant`, `User` and `Session` entities,
  `ApiKey` entity, value objects (`Email`, `PlainPassword`, `ApiKeySecret`),
  typed domain errors, and repository/security ports. Money and ids stay strings;
  no `any` and no floats enter the identity model.
- **Mongo persistence.** Mongoose schemas and repositories for merchants, users,
  sessions and API keys with tenant-composite indexes (`merchantId` first) and
  unique email / token-hash / key-hash constraints. Entities are rehydrated
  through mappers that normalize absent Mongo fields to `undefined`.
- **Security adapters behind ports.** bcrypt password hashing (`bcryptjs`, so the
  Bun postinstall of native `bcrypt` is avoided), HS256 JWT access tokens,
  SHA-256 hashed opaque refresh tokens, HMAC-SHA256 API-key hashing, AES-256-GCM
  secret envelope and `otplib` TOTP — all swappable without touching use-cases.
- **Session issuance.** `SessionIssuer` mints access + refresh pairs, records the
  session family, and supports rotation. Refresh tokens are opaque, stored only
  as SHA-256 hashes, and delivered as an `HttpOnly`, `SameSite=Strict`,
  `Path=/api/v1/auth` cookie.
- **Auth use-cases.** Register merchant owner, login (generic failure, dummy hash
  for unknown email, suspension check), refresh with **family-wide reuse
  detection**, logout, and profile fetch. Login for a 2FA-enrolled user returns a
  short-lived challenge instead of a session (the verify endpoint ships in M3).
- **Redis.** Shared client plus revocation denylist so an access-token `jti` is
  dead the moment a session is revoked or logged out.
- **Presentation.** `AuthController` (`register`, `login`, `refresh`, `logout`,
  `me`), DTO validation, response mappers, cookie service, domain-exception
  filter mapping errors to `{ code, message }`, and the full guard chain wired
  globally: `JwtAuthGuard` (default-deny) → `ApiKeyAuthGuard` → `TenantGuard` →
  `RolesGuard` → `TwoFactorGuard`. `@Public()` opts routes out (health, register,
  login, refresh, logout).
- **Shared layer.** `configureApp` (global prefix `api/v1`, cookie parser,
  whitelist/forbid-unknown validation pipe), `@Public()` moved into
  `libs/common` so infrastructure controllers (health) can opt out, and the env
  schema extended with JWT / cookie / Mongo / Redis settings plus a
  production dev-secret guard.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 20 suites / 101 tests passed |
| Build (4 apps) | `bun run build` | all four emitted |
| Gateway e2e | `bun run test:e2e:gateway` | 2 suites / 14 tests passed |

E2E runs against real containers (`docker-compose.infra.yml`: `nexapay-mongo`,
`nexapay-redis`), test database `nexapay_test`, Redis db 1. Every suite resets
Mongo collections and flushes Redis before running.

## Security properties asserted by tests

- Default-deny: protected routes reject missing/invalid bearer tokens.
- Refresh rotation revokes the **entire family** on replay, including the
  attacker's freshly issued cookie and all related access-token `jti`s.
- Logout revokes the current access token immediately (Redis denylist) and clears
  the cookie; logout without a session stays idempotent.
- Login is constant-time-ish in behavior and never reveals whether an account
  exists (unknown email still runs a dummy bcrypt comparison).
- Suspended accounts are rejected at login and by the JWT guard for already
  issued tokens.
- Tenant guard blocks a token whose `mid` claim does not match the route tenant;
  platform admins are the only cross-tenant role.
- Refresh cookie flags asserted: `HttpOnly`, `SameSite=Strict`,
  `Path=/api/v1/auth`.
- Mongo `null` vs `undefined` normalization covered (a real bug surfaced by the
  API-key rotation path and fixed in the repository mappers).

## Known gaps (intentional, delivered next)

- No HTTP surface yet for TOTP setup/confirm/disable or the 2FA login verify
  endpoint (M3). The use-cases and `TwoFactorGuard` exist and are unit-tested.
- API-key management routes and the machine `X-Api-Key` surface land in M4; the
  domain, use-cases and guard are already in place and unit-tested.
- No step-up endpoint to renew the TOTP window without re-login (M3 concern for
  sensitive operations).

## Next milestone preview

M3 — TOTP enrollment and step-up verification endpoints, admin/merchant
read routes, and RBAC/tenant e2e coverage on top of the M2 guard chain.
