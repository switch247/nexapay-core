# M12 — Reconciliation worker

**Status:** gate passed · **Date:** 2026-05-24

## Scope delivered

- **Reconciliation domain model.** `libs/contracts/src/reconciliation/reconciliation.ts` defines
  `ReconciliationStatus` (`MATCHED` / `DRIFTED` / `ERROR`) and `ReconciliationRun`, an immutable audit
  record of a ledger-vs-bank comparison. `ReconciliationRun` enforces invariants: integer-string balances,
  non-negative settlement counts, and a completed run cannot be completed again.
- **Reconciliation use case.** `ReconcileSettlementsUseCase` compares the ledger `platform:bank`
  balance against the bank's `GET /accounts/1000000001` snapshot, records the run, and returns whether
  they match. A drift is logged and stored; it does not automatically move money (repair is a separate
  operator action). Ledger read failures and bank read failures both produce `ERROR` runs with the offset
  left uncommitted-equivalent state, so the next run re-attempts.
- **Scheduled reconciliation.** `ReconciliationScheduler` runs on a timer
  (`RECONCILIATION_INTERVAL_MS`, default 60 s) and is disabled by default
  (`RECONCILIATION_ENABLED=false`). The timer is unref'd and drained on shutdown, so it never keeps a
  Jest run or process alive. `runOnce()` is available for tests and operator-triggered reconciliation.
- **Persistence.** MongoDB collection `reconciliation_runs` with a unique `runId` index and a
  `(status, startedAt)` index for querying drift history.
- **Admin endpoint.** `POST /api/v1/admin/reconciliation/run` triggers an on-demand reconciliation and
  returns the run record. The bank-worker surface is internal-only and must not be exposed publicly.
- **Configuration.** `RECONCILIATION_ENABLED` and `RECONCILIATION_INTERVAL_MS` are validated in the shared
  env schema and documented in `.env.example`.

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

- When ledger and bank balances agree, the run is `MATCHED` with delta `0`.
- When balances differ, the run is `DRIFTED` with the correct delta and mismatch reason.
- Ledger unavailability produces an `ERROR` run; the event is not lost (retryable).
- Bank unavailability produces an `ERROR` run; the offset-equivalent state is preserved for retry.
- `ReconciliationRun` rejects empty run IDs, malformed accounts, bad currencies, and non-integer balances.
- A completed run cannot be completed again.
- Reconciliation scheduler timer is unref'd and stopped on shutdown.

## Design notes and trade-offs

- **Read-only comparison.** Reconciliation compares balances; it does not initiate repairs. Repair actions
  (re-posting, refunds, manual adjustments) are separate, idempotent operator decisions. This prevents
  automatic double-movement of money.
- **No double-posting.** Settlement ledger entries are already idempotent (derived from event id). Reconciliation
  only reads balances and never posts new entries.
- **ERROR runs are retryable.** Both ledger and bank read failures produce `ERROR` runs. The next scheduled
  run re-attempts the comparison; no state is permanently blocked.
- **Internal-only surface.** The reconciliation admin endpoint lives on the bank-worker's internal HTTP
  surface, which is unauthenticated and must not be exposed to the public internet.
- **Timer hygiene.** The scheduler uses `setInterval().unref()` and `onApplicationShutdown()` to clear the
  timer, matching the pattern used by the webhook dispatcher and outbox relay.

## Known gaps (intentional)

- No automatic repair actions yet; drift is reported but not corrected without operator intervention.
- Reconciliation compares only the platform bank account balance, not individual settlement rows against
  bank transfers. Per-settlement matching can be added when transaction-level bank statements are available.
- No reconciliation run listing endpoint yet; runs can be queried directly from MongoDB.
- The scheduler runs only in the bank-worker; there is no cross-service reconciliation orchestrator.

## Milestone series status

M1–M12 are complete and tagged. The platform now reconciles ledger and bank balances, with drift detection,
audit trails, and on-demand reconciliation. The remaining work (observability, containerization, CI/CD and
deployment) is tracked outside this repository's public docs.
