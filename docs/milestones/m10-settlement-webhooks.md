# M10 — Settlement, webhooks and notifications

**Status:** gate passed · **Date:** 2026-05-22

## Scope delivered

- **Payment event contracts.** `PaymentEventEnvelope` (event id, type,
  occurrence time, `payment.succeeded` payload) is now the single wire shape
  shared by the gateway outbox, the Kafka adapter, the worker consumer and the
  internal replay endpoint. `isPaymentEventEnvelope` is a narrow guard for
  untrusted broker/HTTP input.
- **Settlement contracts.** `SettlementStatus`, `Settlement` and `PayoutAccount`
  live in `libs/contracts/src/settlement/settlement.ts`. Amounts stay integer
  strings of minor units.
- **Webhook contracts and signing.** `libs/contracts/src/webhooks/webhooks.ts`
  defines the endpoint/delivery types, the `x-nexapay-*` headers and the
  documented signature algorithm: HMAC-SHA256 over
  `<unix-timestamp>.<raw-body>`, formatted as `t=<ts>,v1=<hex>`.
  `verifyWebhookSignature` is constant-time and rejects timestamps outside a
  five-minute tolerance.
- **Outbox relay (gateway).** `OutboxRelay` drains pending outbox rows on a
  timer (`OUTBOX_RELAY_*`). A row is marked published only after the broker
  accepts it; a failure stops the batch so per-merchant ordering is preserved.
  Inline publishing remains, so the happy path is immediate and the relay is
  the safety net for broker outages, crashes between commit and publish, and
  rows written by older processes.
- **Worker persistence.** MongoDB collections `payout_accounts`,
  `settlements`, `processed_events`, `webhook_endpoints` and
  `webhook_deliveries`, with tenant-composite unique/lookup indexes and a
  unique `(merchantId, paymentId)` settlement key.
- **Settlement pipeline.** `ProcessPaymentEventUseCase` claims an event id once,
  enqueues webhook deliveries, creates or resumes one settlement per payment,
  posts the ledger entry first (`DEBIT merchant:payable` →
  `CREDIT platform:bank`) and only then submits the bank transfer. Both keys
  derive from the event id, so a retry replays the journal instead of paying
  twice. Retryable bank/ledger failures leave the settlement pending and
  release the event claim; business rejections park it in `DEAD_LETTER`.
- **Kafka consumer.** `KafkaPaymentEventConsumer` runs only when
  `KAFKA_ENABLED=true`, uses manual offset commits, seeks back on retryable
  failures and publishes terminal failures to `KAFKA_DLQ_TOPIC` with the error
  code in headers. If the DLQ is unreachable the offset stays uncommitted, so
  the message is redelivered rather than lost. Without Kafka, a no-op adapter
  keeps the HTTP surface usable.
- **Webhook dispatcher.** A leased, timer-driven sender
  (`WEBHOOK_DISPATCH_ENABLED`) claims due deliveries, signs each attempt with a
  per-endpoint secret derived from `WEBHOOK_SIGNING_SECRET` + merchant id +
  webhook id + `secretVersion`, and retries with exponential backoff. After
  `WEBHOOK_MAX_ATTEMPTS` the delivery becomes `DEAD_LETTER` and can be replayed
  by an operator. An expired lease makes a crashed sender's rows claimable
  again.
- **Secret rotation.** Registering an endpoint returns the derived secret once;
  rotation increments `secretVersion` and returns the new secret. Only
  derivation inputs are stored server-side.
- **Notifications.** `NotificationSender` is a port; the log adapter receives
  completed/failed settlement notifications on a best-effort basis, so a
  provider outage cannot turn a completed payout into a retry.
- **Internal HTTP surface.**
  - `PUT/GET /api/v1/worker/payout-accounts/:merchantId`
  - `GET /api/v1/worker/settlements` and
    `GET /api/v1/worker/settlements/:merchantId/:paymentId`
  - `POST /api/v1/worker/payment-events` (same validation/idempotency path as
    Kafka; supports replay)
  - `POST/GET /api/v1/worker/webhooks`,
    `DELETE /api/v1/worker/webhooks/:merchantId/:webhookId`,
    `POST /api/v1/worker/webhooks/:merchantId/:webhookId/rotate-secret`
  - `GET /api/v1/worker/webhook-deliveries` and
    `POST /api/v1/worker/webhook-deliveries/:merchantId/:deliveryId/replay`
  `BankExceptionFilter` maps worker errors to 400/404/409/422/503 and adds
  `Retry-After: 1` for retryable failures.
- **Configuration.** `KAFKA_CONSUMER_GROUP`, `KAFKA_DLQ_TOPIC`,
  `OUTBOX_RELAY_*`, `SETTLEMENT_*`, `WEBHOOK_*` are validated in the shared env
  schema, documented in `.env.example`, and `WEBHOOK_SIGNING_SECRET` is
  rejected when it still has its development default in production.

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

The worker suite boots a real ledger on a pinned HTTP port and the mock SOAP
bank in-process, then drives settlement through the real HTTP clients and
`SoapBankGateway`. Webhook deliveries go to a real `node:http` receiver; no
bank, ledger, HTTP or repository doubles are used in the e2e path.

## Properties asserted by tests

- A `payment.succeeded` event settles `net` from `merchant:payable` to
  `platform:bank`, moves the same amount in the bank, and records a
  `COMPLETED` settlement with a `BNK-…` reference.
- A redelivered event returns `duplicate: true`, creates no second transfer and
  sends no second webhook.
- A merchant without a payout account is parked as `DEAD_LETTER` /
  `NO_PAYOUT_ACCOUNT`; a payout in another currency is rejected.
- A malformed event (amount ≠ fee + net, non-integer money, bad merchant id)
  is rejected before any ledger or bank call.
- A transient bank outage keeps the settlement pending and releases the event
  claim; an unavailable ledger never reaches the bank.
- A different worker owning the event causes a retryable
  `EVENT_IN_PROGRESS` instead of parallel processing.
- Webhook bodies are byte-identical to the signed payload and verify with the
  secret returned at registration.
- A non-2xx endpoint is retried with backoff, dead-lettered after
  `WEBHOOK_MAX_ATTEMPTS`, and succeeds after an operator replay with a fresh
  attempt count.
- Replay is refused for a succeeded delivery; deleting an endpoint parks its
  in-flight deliveries.
- The signature helper accepts the documented algorithm and rejects a tampered
  body, a stale timestamp, a malformed header and a different secret.
- The Kafka adapter commits `offset + 1` on success, seeks back on retryable
  errors, dead-letters terminal errors and leaves the offset uncommitted when
  the DLQ publish fails.
- The outbox relay publishes in order, marks rows only on ack, stops the batch
  on the first failure, respects the batch size and never overlaps batches.
- Settlement and delivery entities enforce their state machines and attempt
  limits; secret derivation is deterministic per endpoint/version and changes
  on rotation.

## Design notes and trade-offs

- **Ledger first, bank second.** A bank failure after a successful ledger
  posting retries the idempotent journal entry, then the bank. The opposite
  order could pay a merchant without releasing the payable balance.
- **Two idempotency keys, both event-derived.** `stl_<sha256(eventId)>` for the
  ledger and `stl-<sha256(eventId)>` for the bank transfer. No clock or random
  value participates, so retries and redeliveries converge on the same row.
- **Event claim with a lease.** `processed_events` is claimed for 30 s and
  completed only after the settlement succeeds. A crash mid-flight becomes
  claimable again instead of blocking the event forever.
- **Leased webhook sends.** Claiming a delivery sets `lockedUntil` before the
  HTTP call, so two dispatcher instances do not send the same attempt. The
  lease expires if the sender dies.
- **Derived, not stored, secrets.** The database holds only `secretVersion`;
  the signing secret is recomputed from the master key. Rotating is a single
  increment and a leaked database does not expose endpoint secrets.
- **Worker-local ledger client.** `RestLedgerClient` implements
  `ILedgerTransport` over the ledger's REST API instead of importing gateway
  internals, keeping the two deployables independent.
- **HTTP replay is a first-class path.** The internal ingest endpoint runs the
  same parser and use case as Kafka, which is what makes settlement testable
  without a broker and lets an operator re-drive a dead-lettered event.
- **Best-effort notifications.** They are deliberately outside the transaction:
  a notification provider outage must not fail or duplicate a payout.
- **Timers are unref'd and drained.** Both the gateway relay and the worker
  dispatcher stop their interval on shutdown and the dispatcher awaits its
  in-flight batch during `onModuleDestroy`, before Mongoose closes.

## Known gaps (intentional)

- Settlement is one payout per `payment.succeeded`; there is no batching,
  schedule, minimum threshold or manual approval flow.
- No reconciliation against the bank yet; M12 will compare ledger settlement
  accounts with bank snapshots.
- Webhook payloads are not persisted with a replayable event store; replay
  re-sends the stored delivery body only.
- No circuit breaker around the bank or webhook sender; retries are bounded by
  attempt counts and backoff.
- The internal worker surface has no authentication, matching the internal
  ledger/bank surfaces. It must not be exposed publicly.
- Delivery listing is `limit`-only; cursor pagination arrives with the
  developer portal.
- Notifications use a log adapter only; no email/SMS provider is integrated.
- Kafka is disabled by default; the DLQ path is covered by adapter unit tests,
  not by a live broker in e2e.

## Milestone series status

M1–M10 are complete and tagged. `payment.succeeded` now becomes a durable
settlement, a signed merchant webhook and a notification, with an outbox relay,
a DLQ and operator replay closing the delivery loop. The remaining work
(developer portal, reconciliation, observability, containerization, CI/CD and
deployment) is tracked outside this repository's public docs.
