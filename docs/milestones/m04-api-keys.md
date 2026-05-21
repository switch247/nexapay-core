# M4 — Merchant API keys and the machine surface

**Status:** gate passed · **Date:** 2026-05-19

## Scope delivered

- **Key lifecycle.** `POST /api/v1/merchants/:merchantId/api-keys` creates a key,
  `GET` lists them, `POST :apiKeyId/rotate` issues a replacement and marks the
  old key `ROTATED`, and `DELETE :apiKeyId` revokes. Secrets are opaque
  `np_test_…` / `np_live_…` values, returned **exactly once** and never listable.
- **Storage.** Only an HMAC-SHA256 digest (keyed with a server pepper) is stored;
  the prefix and last four characters are kept for display masks. Uniqueness is
  enforced on the digest, and lists never include the hash.
- **Machine authentication.** `GET /api/v1/merchant/me` is guarded by
  `@ApiKeyAuth()` + `X-Api-Key`. It returns the merchant summary plus the key's
  id, environment and scopes, letting an integrator verify a key without
  creating a charge. A JWT is not accepted in place of a key, and vice versa.
- **Environment binding.** A test key presented against live expectations is
  rejected; live keys are exercised end-to-end.
- **Authorization.** Key management requires `MERCHANT_OWNER` **and** a fresh
  TOTP step-up (`@RequireTwoFactor`); listing also allows `DEVELOPER`. Tenant
  isolation is enforced by `TenantGuard` on the `:merchantId` route, and
  repository queries are additionally scoped by `merchantId`.
- **Auditability.** The guard throttles `lastUsedAt` writes to at most once per
  minute to avoid a write per request, while still surfacing recent usage.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 20 suites / 101 tests passed |
| Build (4 apps) | `bun run build` | all four emitted |
| Gateway e2e | `bun run test:e2e:gateway` | 5 suites / 43 tests passed |

## Security properties asserted by tests

- The secret is present only in the create/rotate response; list entries expose
  `masked`/`lastFour` but no `secret` or `keyHash`.
- Missing, malformed and unknown keys all return a generic `401`.
- Rotation invalidates the previous secret immediately; the old key reads as
  `ROTATED` in the list.
- Revocation invalidates the key immediately and the list reports `REVOKED`.
- A JWT cannot substitute for an API key on the machine route.
- Non-owner roles cannot create keys; users without an enrolled/ fresh second
  factor receive `MFA_ENROLLMENT_REQUIRED`.
- A merchant cannot read or mutate another merchant's keys (`403`); the owning
  merchant still can.
- Payload validation rejects short names and unknown environments.

## Persistence fix carried by this milestone

Mongo stores explicit `null` for cleared optional fields (e.g. `revokedAt`).
All `toEntity` mappers now normalize `null` → `undefined`. Without this, rotating
or revoking a key produced a `500` because the entity treated `null` as a
present value. This was caught by the API-key e2e suite and fixed in the Mongo
repositories (users, sessions, API keys).

## Known gaps (intentional)

- No key `scopes` editing UI/endpoint yet; new keys get the default scope set.
- No per-key rate limiting or IP allow-list (later hardening milestone).
- The step-up window is still refreshed by re-login rather than a dedicated
  endpoint.

## Milestone series status

M1–M4 are complete and tagged (`m01…`, `m02…`, `m03…`, `m04…`). The identity,
session, two-factor and API-key foundation is now in place for the payment
intake milestones that follow.
