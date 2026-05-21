# M9 — Mock SOAP bank and adapter

**Status:** gate passed · **Date:** 2026-05-21

## Scope delivered

- **Provider-neutral bank contract.** `libs/contracts/src/banking/banking.ts`
  defines `IBankGateway`, `BankAccount`, `BankTransfer`, `BankTransferRequest`,
  the `BankErrorCode` enum and `BankGatewayError`. Amounts are integer strings
  of minor units, so the XML boundary cannot introduce a float.
- **Legacy bank simulator.** `apps/mock-bank-soap` seeds four deterministic
  accounts (NexaPay Settlement, Legacy Merchant, a blocked account and a EUR
  account), validates identifiers, moves funds atomically in memory and
  records every transfer. A repeated `transferId` with the same payload is a
  replay; the same id with a different payload is `DUPLICATE_REFERENCE`.
  Bank references are deterministic: `BNK-<sha256(transferId)[0:12]>`.
- **SOAP endpoint.** A hand-written WSDL exposes `GetAccount`,
  `SubmitTransfer` and `GetTransferStatus` on a dedicated listener
  (`BANK_SOAP_PORT`, default `4011`). Health and the chaos control API stay on
  the Nest HTTP port (`PORT`, default `4010`), so production-shaped clients
  never see the control surface.
- **Chaos injection.** `PUT /api/v1/mock-bank/chaos` selects
  `none | fault | malformed | timeout | latency` (`latencyMs` bounded to
  60 s). `POST /api/v1/mock-bank/reset` restores the seed data and disables
  chaos. Modes are deterministic, which makes every failure scenario
  reproducible in e2e.
- **SOAP adapter.** `SoapBankGateway` implements `IBankGateway` with one
  cached client per process, a per-call deadline
  (`BANK_SOAP_TIMEOUT_MS`), typed response guards and stable error mapping.
  The configured URL overrides the WSDL's advertised address, so the same
  WSDL works on any port.
- **Typed faults.** The simulator puts the `BankErrorCode` in the SOAP
  `faultcode`; the adapter restores it from the parsed fault (and falls back
  to the faultcode prefix in the error message). Timeouts, refused
  connections and malformed XML become `TIMEOUT`, `UNAVAILABLE` and
  `MALFORMED_RESPONSE`.
- **Worker surface.** `GET /api/v1/bank/accounts/:accountNumber`,
  `POST /api/v1/bank/transfers` and
  `GET /api/v1/bank/transfers/:transferId` expose the neutral contract.
  `BankExceptionFilter` maps `INVALID_REQUEST` → 400, unknown account/transfer
  → 404, blocked/currency/duplicate → 409, insufficient funds → 422,
  timeout/unavailable → 503, malformed/upstream fault → 502. Retryable
  failures carry `Retry-After: 1`.
- **Configuration.** `BANK_SOAP_PORT`, `BANK_SOAP_URL` and
  `BANK_SOAP_TIMEOUT_MS` are validated in the shared env schema and
  documented in `.env.example`.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 39 suites / 218 tests passed |
| Build (4 apps + proto) | `bun run build` | all four emitted, proto copied |
| Gateway e2e | `bun run test:e2e:gateway` | 7 suites / 61 tests passed |
| Ledger e2e | `bun run test:e2e:ledger` | 3 suites / 21 tests passed |
| Worker e2e | `bun run test:e2e:worker` | 2 suites / 13 tests passed |
| SOAP e2e | `bun run test:e2e:soap` | 2 suites / 13 tests passed |
| Full e2e | `bun run test:e2e` | 14 suites / 108 tests passed |

The worker suite boots the mock bank in-process and drives the real adapter
over HTTP/SOAP; the SOAP suite drives the simulator with a real `soap` client.
No bank, transport or repository doubles are used in either suite.

## Properties asserted by tests

- The WSDL is served on `GET /bank/soap`, and a `soap` client describes all
  three operations.
- A seeded account is returned with a string balance and status.
- A transfer moves `25000` minor units, returns a `BNK-…` reference, records
  the transfer and is readable through `GetTransferStatus`.
- Replaying the identical transfer returns the original reference with
  `replayed: true` and moves no money again.
- Reusing a `transferId` with a different amount returns
  `DUPLICATE_REFERENCE` and leaves balances untouched.
- Insufficient funds, blocked accounts, currency mismatches, unknown accounts
  and unknown transfers return their typed codes.
- The control API validates modes and latency bounds; `reset` restores seed
  balances and clears chaos.
- `fault`, `malformed`, `timeout` and `latency` modes are observable through
  the real client/adapter and map to 502, 502, 503 and a delayed 200.
- Malformed response bodies and incomplete payloads are rejected as
  `MALFORMED_RESPONSE` rather than being coerced into an account.
- A failed client creation is not cached: the next call retries and succeeds.
- Unit tests cover fault extraction from the parsed envelope and from the
  message prefix, unknown fault codes, timeouts, refused connections,
  malformed XML and retry after client-creation failure.

## Design notes and trade-offs

- **Manual HTTP handler.** `soap.listen` owns the response, which makes
  malformed XML and deliberate hangs impossible. The server creates the
  listener itself and delegates normal traffic to
  `SoapServer.processRequest`, so envelope handling is still the library's.
- **Two ports, one process.** Health/control on `PORT`, SOAP on
  `BANK_SOAP_PORT`. A single port would expose chaos controls to SOAP
  clients and make the simulator unlike a real bank endpoint.
- **The faultcode is the contract.** Business codes travel in `faultcode`
  rather than in free-text `faultstring`, so the adapter does not parse
  prose. A message-prefix fallback keeps older `soap` versions working.
- **Per-call deadline.** `soap` only forwards per-operation options to the
  HTTP client, so the deadline is applied to each call rather than to the
  WSDL fetch. The WSDL fetch is local and short-lived in this sandbox.
- **Explicit endpoint override.** The WSDL advertises the default sandbox
  address; `setEndpoint(url)` makes the configured `BANK_SOAP_URL`
  authoritative, which is what lets tests pin a non-default port.
- **In-memory bank.** The simulator is single-threaded, so a debit/credit
  pair is atomic by construction. Persistence is deliberately out of scope:
  a restart re-seeds the sandbox.
- **Retryable vs terminal.** `TIMEOUT`, `UNAVAILABLE` and `UPSTREAM_FAULT`
  are marked retryable; business rejections are not. The HTTP layer exposes
  this through `Retry-After` and stable codes.

## Known gaps (intentional)

- No retry/backoff or circuit breaker around the adapter yet; the error codes
  and `isRetryableBankError` are the seam for the reconciliation worker.
- Transfers are not persisted by the worker; the bank is the record of
  truth. Durable settlement state arrives with the settlement/reconciliation
  milestones.
- The internal bank surface has no authentication, matching the internal
  ledger surface. It must not be exposed publicly.
- Chaos is deterministic, not probabilistic. There is no random failure
  rate; tests and demos choose a mode explicitly.
- The WSDL advertises a fixed sandbox address; clients must override the
  endpoint when the port differs.
- No SOAP WS-Security, MTOM or signing: the simulator is a protocol-shape
  exercise, not a bank certification.

## Milestone series status

M1–M9 are complete and tagged. The platform can now take idempotent, priced
payments over a real ledger and move money through a legacy SOAP bank
simulator behind a provider-neutral port. The remaining work (settlement,
webhooks, developer portal, reconciliation, observability, containerization,
CI/CD and deployment) is tracked outside this repository's public docs.
