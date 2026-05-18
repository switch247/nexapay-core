# M3 — TOTP two-factor, step-up sessions, RBAC reads

**Status:** gate passed · **Date:** 2026-11-19

## Scope delivered

- **TOTP enrolment.** `POST /api/v1/auth/2fa/setup` returns the base32 secret and
  `otpauth://` URL exactly once (encrypted at rest with AES-256-GCM),
  `POST /api/v1/auth/2fa/confirm` verifies the first code and flips the factor
  on, and `POST /api/v1/auth/2fa/disable` requires **both** the account password
  and a current code so a stolen access token cannot remove the protection.
- **Second login step.** `POST /api/v1/auth/2fa/verify` completes a password
  challenge with a TOTP code and issues a session whose `amr` contains
  `pwd` + `totp` and which carries a `tfaAt` step-up timestamp.
- **Challenge hardening.** MFA challenge tokens are type-tagged, short-lived,
  single-use in Redis, and burned on the first failed verification. TOTP codes
  are single-use across challenges (`totp:<user>:<code>`), with separate
  namespaces for setup and disable, closing the replay window that `otplib`'s
  ±1-step window alone would leave open.
- **Step-up enforcement.** `TwoFactorGuard` is now exercised end-to-end: an
  enrolled user must present a fresh `totp` factor within
  `MFA_STEP_UP_TTL_SECONDS` (300 s) or receives `403`. Users with no enrolled
  factor receive `MFA_ENROLLMENT_REQUIRED` instead of silently proceeding.
- **Merchant and admin reads.** `GET /api/v1/merchants/:merchantId` (owner,
  developer, admin; tenant-scoped) and `GET /api/v1/admin/merchants` (platform
  admin only, validated `limit`).
- **RBAC and tenant e2e.** Admin cross-tenant access, merchant rejection on
  admin routes, tenant mismatch rejection, default-deny for missing credentials,
  and immediate rejection of suspended accounts using already-issued tokens.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 20 suites / 101 tests passed |
| Build (4 apps) | `bun run build` | all four emitted |
| Gateway e2e | `bun run test:e2e:gateway` | 4 suites / 29 tests passed |

## Security properties asserted by tests

- Setup cannot be started twice for an already-enrolled account (`409`).
- A wrong code during confirm or verify fails and the challenge cannot be replayed
  afterwards (`already used`).
- A used TOTP code is rejected on the next challenge even inside the algorithm's
  tolerance window.
- Sensitive operations outside the step-up window, or with `amr` lacking `totp`,
  are rejected by `TwoFactorGuard`.
- Password-only sessions for non-enrolled users are denied sensitive routes with
  `MFA_ENROLLMENT_REQUIRED` (no silent downgrade).
- Admin routes reject merchant roles; tenant routes reject foreign `merchantId`;
  a suspended account loses access on the next request, not on the next login.

## Known gaps (intentional, delivered next)

- No API-key management HTTP surface yet (create/list/rotate/revoke) — M4.
- No endpoint to renew the TOTP step-up without a full re-login; users re-login
  after the 5-minute window. A dedicated step-up endpoint is a later concern.

## Next milestone preview

M4 — merchant API-key lifecycle (opaque `np_test_`/`np_live_` secrets returned
once, rotation, revocation), the `X-Api-Key` machine surface, and API-key e2e
coverage including tenant isolation.
