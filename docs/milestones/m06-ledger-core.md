# M6 — Ledger core (MySQL double entry)

**Status:** gate passed · **Date:** 2026-11-19

## Scope delivered

- **Double-entry domain.** `Money` is an exact value object over `bigint` minor
  units; `Account` stores a credit-positive balance; `LedgerTransaction` is
  immutable and refuses to exist unless it has 2–100 lines, positive integer
  amounts, one currency, and debits equal credits. No JavaScript number ever
  touches money.
- **MySQL persistence (InnoDB).** Three tables with tenant-composite keys:
  `ledger_accounts` (PK `merchant_id, account_id`), `ledger_transactions`
  (unique `merchant_id, idempotency_key`, index `merchant_id, created_at`) and
  `ledger_entries` (FK to the transaction, index `merchant_id, account_id,
  created_at`, `CHECK amount_minor > 0`). The schema bootstraps idempotently
  (`LEDGER_AUTO_MIGRATE`), and the test database can be auto-created
  (`MYSQL_AUTO_CREATE_DATABASE`, local/test only).
- **Atomic posting.** One database transaction: read the idempotency key,
  lock every touched account with `SELECT … FOR UPDATE` in sorted order, apply
  the net movement in memory (so an overdraw aborts before writing), insert the
  journal header and lines, then write absolute balances. Deadlocks and lock
  waits surface as retryable `LOCK_CONTENTION`.
- **Idempotency.** A canonical SHA-256 fingerprint of the economic request is
  stored with the transaction. Replays return the original transaction with
  `replayed: true`; the same key with a different payload returns
  `IDEMPOTENCY_CONFLICT`. Concurrent identical requests are resolved by the
  unique index (one writes, the other replays).
- **Overdraft protection.** Accounts that do not allow a negative balance
  (merchant payable, revenue) reject debits beyond their balance with
  `INSUFFICIENT_FUNDS` (HTTP 422). Clearing/funding accounts opt in with
  `allowNegative`.
- **Internal REST surface.** `POST /api/v1/ledger/accounts`,
  `GET /api/v1/ledger/accounts/:merchantId/:accountId`,
  `…/balance?currency=`, `POST /api/v1/ledger/transactions`,
  `GET /api/v1/ledger/:merchantId/transactions` and a transaction detail route.
  A ledger-specific exception filter maps every `LedgerErrorCode` to a stable
  HTTP status and error body.
- **Shared contracts.** `ILedgerTransport` now covers idempotent account
  provisioning (`ensureAccount`), account summaries, references and direction
  types, so the M7 REST/gRPC adapters and the M8 payment flow use one contract.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 26 suites / 143 tests passed |
| Build (4 apps) | `bun run build` | all four emitted |
| Ledger e2e | `bun run test:e2e:ledger` | 2 suites / 13 tests passed |
| Full e2e | `bun run test:e2e` | 10 suites / 66 tests passed |

## Properties asserted by tests

- A balanced three-line payment posting (clearing debit, payable credit, fee
  credit) is accepted and reflected in every balance.
- Unbalanced transactions are rejected with `UNBALANCED_TRANSACTION` and write
  nothing.
- Floats, zero/negative amounts, mixed currencies and malformed idempotency
  keys are rejected before persistence.
- An identical retry returns the same `transactionId` with `replayed: true`,
  exactly one journal header, and no additional balance movement.
- A different payload under the same key returns `IDEMPOTENCY_CONFLICT`.
- Two concurrent identical requests produce one 201 and one 200 replay.
- Two concurrent debits of 800 against a 1 000 balance produce exactly one
  success and one `INSUFFICIENT_FUNDS`; the final balance is 200.
- Duplicate account creation returns `ACCOUNT_EXISTS`; unknown accounts return
  `ACCOUNT_NOT_FOUND`; another tenant cannot read the transaction.
- Money round-trips BIGINT-max without precision loss.

## Design notes and trade-offs

- **Balances are maintained, not derived.** `balance_minor` is updated inside
  the same transaction that writes the journal lines, so reads are a single row
  lookup. A reconciliation job (M12) will re-derive balances from entries.
- **Lock ordering is alphabetical.** Every posting locks accounts in sorted
  order, which prevents the classic transfer deadlock.
- **No locking read on the idempotency key.** A `FOR UPDATE` on a missing key
  takes a gap lock and caused a real deadlock between two unrelated postings in
  the e2e suite; the unique index is sufficient for the race.
- **Schema bootstrap, not migrations.** `CREATE TABLE IF NOT EXISTS` keeps the
  sandbox bootable with zero setup. Versioned migrations and a backfill path are
  deferred to the deployment milestone.
- **Mandatory two-sided posting.** There is intentionally no “set balance”
  endpoint: accounts are created at zero and only change through a balanced
  transaction, with a funding/clearing account absorbing the other side.

## Known gaps (intentional)

- No account freeze/close lifecycle yet.
- Currency is assumed to have two decimals by the payment layer (M8); the ledger
  itself is currency-agnostic and uses whatever minor units it is given.
- No pagination cursor (limit only) and no date-range query yet.
- No gRPC surface in this milestone; it arrives in M7 behind `ILedgerTransport`.

## Milestone series status

M1–M6 are complete and tagged. Identity, sessions, 2FA, RBAC, API keys, the
hardened edge and the double-entry ledger core are in place. M7 adds the
switchable gRPC/REST transport, and M8 builds the payment intake on top.
