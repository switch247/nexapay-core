# M7 — Switchable gRPC/REST transport

**Status:** gate passed · **Date:** 2026-05-19

## Scope delivered

- **One contract, two protocols.** `ILedgerTransport` (in `@nexapay/contracts`)
  is the only ledger port the gateway knows. `TRANSPORT_MODE=grpc|rest` selects
  `GrpcLedgerAdapter` or `RestLedgerAdapter` at boot; callers inject the
  `LEDGER_TRANSPORT` token and never branch on the transport.
- **Hybrid ledger process.** `ledger-service` now starts an HTTP listener and a
  gRPC microservice in the same process. Both surfaces are backed by the same
  application use cases (`CreateAccount`, `GetAccount`, `GetBalance`,
  `PostTransaction`, …), so there is no duplicated business logic.
- **Shared proto.** `libs/contracts/proto/ledger.proto` (package
  `nexapay.ledger.v1`) declares `EnsureAccount`, `PostTransaction` and
  `GetBalance`. Money stays an integer string of minor units on the wire.
  `bun run build` copies the proto to `dist/libs/contracts/proto`, and
  `resolveLedgerProtoPath()` resolves source and built layouts.
- **Typed errors across the wire.** The ledger maps each `LedgerErrorCode` to a
  gRPC status and JSON-encodes the stable code in the status details. The
  gateway decodes it back into `LedgerTransportError`, so a caller sees
  `INSUFFICIENT_FUNDS`/`IDEMPOTENCY_CONFLICT`/… identically over both
  transports. Status-only failures fall back to a status→code map.
- **REST adapter.** `fetch` with an `AbortSignal` deadline; transport timeouts
  become `TRANSPORT_TIMEOUT`, connection failures `TRANSPORT_UNAVAILABLE`, and
  typed error bodies are preserved. `ensureAccount` is idempotent: an
  `ACCOUNT_EXISTS` response fetches the existing account and rejects a currency
  clash.
- **gRPC adapter.** `@grpc/grpc-js` + `@grpc/proto-loader` with `keepCase`,
  per-call deadlines derived from `LEDGER_TIMEOUT_MS`, and lifecycle cleanup on
  application shutdown.
- **Configuration.** `TRANSPORT_MODE`, `LEDGER_GRPC_URL`, `LEDGER_GRPC_PORT`,
  `LEDGER_HTTP_URL` and `LEDGER_TIMEOUT_MS` are validated in the shared env
  schema; gRPC is the default.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 29 suites / 158 tests passed |
| Build (4 apps + proto) | `bun run build` | all four emitted, proto copied |
| Ledger e2e | `bun run test:e2e:ledger` | 3 suites / 21 tests passed |
| Full e2e | `bun run test:e2e` | 11 suites / 79 tests passed |

## Properties asserted by tests

- Balances read over REST and gRPC are identical after the same posting.
- A replay of the same idempotency key returns the original `transactionId`
  with `replayed: true` on either transport, including REST→gRPC.
- The same key with a different payload returns `IDEMPOTENCY_CONFLICT` on both.
- `UNBALANCED_TRANSACTION`, `INSUFFICIENT_FUNDS`, `ACCOUNT_NOT_FOUND` and
  `CURRENCY_MISMATCH` surface with the same codes over both transports.
- `ensureAccount` is idempotent on both transports and rejects a currency clash.
- `9007199254740993` (2^53 + 1) round-trips unchanged over gRPC.
- Concurrent REST and gRPC retries of one key produce one posting (one original,
  one replay) and a single balance movement.
- Tenant isolation holds on the gRPC path.
- `LedgerClientModule` selects the correct adapter from `TRANSPORT_MODE`.

## Design notes and trade-offs

- **Transport is an infrastructure choice.** The domain/application layers do
  not import `@grpc/grpc-js` or `fetch`; only `infrastructure/ledger` does.
- **Deadline at the edge.** `LEDGER_TIMEOUT_MS` is applied per call rather than
  globally, so a slow posting cannot hold a channel forever.
- **Error codes are the contract.** gRPC's status enum is too coarse to carry
  `IDEMPOTENCY_CONFLICT` vs `ACCOUNT_EXISTS`, hence the JSON details payload;
  the adapter also tolerates plain status-only errors.
- **`EnsureAccount` is a convenience, not an upsert.** It returns the existing
  account if present but will not silently change its currency or type.
- **One process, two listeners.** Keeping REST alongside gRPC means the M6
  evidence and health checks stay valid and operators can fall back by config.

## Known gaps (intentional)

- No client-side retry policy yet; `isRetryableLedgerError` marks the transient
  codes and M8 consumes it for payment postings.
- No TLS/mTLS between services; deployment hardening is M16.
- No gRPC reflection or health service; readiness continues to use the HTTP
  health endpoint.
- The gRPC surface exposes the three calls the gateway needs; transaction
  listing remains REST-only until a consumer requires it.

## Milestone series status

M1–M7 are complete and tagged. The ledger is reachable over a switchable
transport with identical semantics. M8 adds payment intake, fee calculation,
Mongo persistence, an outbox and a Kafka producer on top of this port.
