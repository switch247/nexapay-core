# M8 — Payments and Kafka producer

**Status:** gate passed · **Date:** 2026-05-20

## Scope delivered

- **Payment intake API.** `POST /api/v1/payments` is machine-only (`X-Api-Key`,
  `payments:write`), requires an `Idempotency-Key` header and returns `201` for
  a new charge or `200` for an idempotent replay. `GET /api/v1/payments` and
  `GET /api/v1/payments/:paymentId` are scoped to the key's merchant.
- **Exact money.** `Money` holds positive integer minor units as `bigint`; the
  wire, Mongo and ledger formats are strings. Floats, signs, zero and
  lowercase currencies are rejected before anything is posted.
- **Fee policy.** `FeePolicy` charges `PAYMENT_FEE_BPS` of the amount (floored)
  plus `PAYMENT_FEE_FIXED_MINOR`. A fee that would consume the whole payment is
  rejected. With the defaults (290 bps + 30) a `10000` charge yields a `320`
  fee and a `9680` net.
- **Ledger posting.** The payment use case provisions `platform:clearing`
  (ASSET), `merchant:payable` (LIABILITY) and `platform:fees` (REVENUE), then
  posts one balanced transaction: DEBIT clearing for the amount, CREDIT payable
  for the net, CREDIT fees for the fee (omitted when zero).
- **Crash-safe idempotency.** The ledger key is deterministic:
  `pay_<sha256(merchantId:idempotencyKey)[0:48]>`. A retry after a crash before
  Mongo persistence replays the same journal entry instead of charging twice.
- **Payload conflicts.** Every create request is fingerprinted
  (`sha256` of the canonical request, metadata keys sorted). Reusing a key with
  a different amount/currency/description/reference/metadata returns `409`.
- **Persist only after success.** The payment document is written only after
  the ledger posting succeeded, with a unique
  `(merchantId, idempotencyKey)` index and a unique `paymentId`. A concurrent
  duplicate loses the unique race and returns the winner as a replay.
- **Transactional outbox.** A `payment.succeeded` event is appended to
  `outbox_events` after the payment is committed. Kafka is opt-in
  (`KAFKA_ENABLED=false` by default); with Kafka disabled a no-op publisher
  still marks the event delivered so the flow is exercised end to end. With
  Kafka enabled, messages are keyed by `merchantId` and carry `event-id`,
  `event-type` and `aggregate-id` headers.
- **Failure mapping.** Retryable ledger failures (`TRANSPORT_UNAVAILABLE`,
  `TRANSPORT_TIMEOUT`, `DEADLINE_EXCEEDED`, `LOCK_CONTENTION`) become
  `LEDGER_UNAVAILABLE` → `503`; other ledger business failures become
  `PAYMENT_FAILED` → `422`. Validation failures stay `400`, idempotency
  conflicts `409`.
- **Configuration.** `KAFKA_ENABLED`, `KAFKA_CLIENT_ID`, `KAFKA_PAYMENT_TOPIC`,
  `PAYMENT_FEE_BPS` and `PAYMENT_FEE_FIXED_MINOR` are validated in the shared
  env schema and documented in `.env.example`.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 36 suites / 192 tests passed |
| Build (4 apps + proto) | `bun run build` | all four emitted, proto copied |
| Gateway e2e | `bun run test:e2e:gateway` | 7 suites / 61 tests passed |
| Ledger e2e | `bun run test:e2e:ledger` | 3 suites / 21 tests passed |
| Full e2e | `bun run test:e2e` | 12 suites / 84 tests passed |

The payments e2e suite boots a real ledger (HTTP + gRPC on a pinned port) and
the real gateway against MongoDB, Redis and MySQL — no transport or repository
doubles.

## Properties asserted by tests

- A `10000` charge returns `201` with `fee: "320"`, `net: "9680"` and a ledger
  transaction id; the journal balances: clearing `-10000`, payable `9680`,
  fees `320` (credit-positive convention), summing to zero.
- Replaying the identical request returns `200`, the same `paymentId` and
  `replayed: true`, and leaves the payable balance unchanged.
- The same key with a different amount returns `409` and moves no money.
- A missing or malformed `Idempotency-Key` returns `400`; float amounts,
  lowercase currencies and zero amounts return `400`.
- An amount that cannot cover the fee returns `400` without a ledger posting.
- The outbox row exists for the payment, carries the priced payload and is
  marked published when the no-op publisher succeeds.
- `GET /payments/:id` returns the charge to its owner and `404` to another
  tenant; the foreign tenant's list is empty.
- Two merchants can use the same idempotency key independently, each with its
  own posting and balance.
- Unit tests cover fee rounding, cross-currency rejection, zero-fee two-line
  postings, transport-failure mapping, publisher failure leaving the event
  pending, the concurrent-winner path and the Kafka envelope/key.

## Design notes and trade-offs

- **No payment without a journal entry.** Pricing and validation run before the
  ledger call, and persistence runs after it. The only possible orphan is a
  ledger transaction whose Mongo write was lost; the deterministic key makes
  the retry converge on the same posting.
- **Idempotency is layered.** Mongo's unique index is the authority; the
  pre-check exists only to answer replays cheaply. The ledger key is derived
  from the same pair, so both layers agree without coordination.
- **The outbox is the source of truth for delivery.** A broker failure leaves
  `publishedAt` unset and the charge still succeeds; the M12 relay can retry
  without re-posting money.
- **Kafka is opt-in.** The sandbox and CI need no broker, and production flips
  a single flag.
- **Fees are global for now.** Per-merchant pricing belongs to a later
  commercial milestone; the `FEE_POLICY` token keeps that change local.
- **Errors are coarse at the edge.** `422 PAYMENT_FAILED` intentionally hides
  which ledger invariant rejected the charge; the ledger keeps the detail.

## Known gaps (intentional)

- No outbox relay/consumer in this milestone: events are appended and published
  inline; M12 adds the scheduled relay for pending rows.
- Publishing is awaited in the request path. A slow broker delays the response
  (bounded by the producer's retry policy) but never fails the charge; the
  relay makes the wait unnecessary later.
- No refunds, partial captures or per-merchant fee overrides.
- Listing is `limit`-only; cursor pagination arrives with the developer portal
  (M11).
- Payment `metadata` is stored but not echoed in the response yet.

## Milestone series status

M1–M8 are complete and tagged. The gateway can now take idempotent, priced
charges over a real ledger and emit durable payment events. M9 adds the mock
SOAP bank and its adapter.
