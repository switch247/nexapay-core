# NexaPay Core

NexaPay is a distributed **payment gateway and merchant platform** built as a
sandbox reference implementation of a fintech aggregator. It covers the full
path from merchant onboarding and API-key management through idempotent
payment intake, platform pricing, double-entry accounting, and settlement
through a legacy **SOAP/XML bank** interface.

The codebase is a strict TypeScript NestJS monorepo organised in Clean/
Hexagonal layers. Money is always exact, every mutation is tenant-scoped and
retry-safe, and the legacy bank is isolated behind a provider-neutral port.

> **Simulation only.** There is no live banking connection and no real money
> movement. The "bank" is a local SOAP simulator with deterministic chaos
> injection. The project is not PCI-DSS or KYC certified and must not be used
> to process real payments.

## What is included

- **Identity and sessions** — merchant registration, password login, rotating
  refresh tokens, server-side sessions and default-deny authorization.
- **Two-factor authentication** — TOTP enrolment, confirmation and step-up
  login for sensitive operations, with encrypted seeds.
- **Role-based access control** — owner, admin and member roles, plus
  machine credentials for the payments API.
- **Merchant API keys** — issue, rotate and revoke keys; only the secret is
  returned once and only an HMAC digest is stored.
- **Payments** — `POST /api/v1/payments` with an `Idempotency-Key`, exact
  minor-unit amounts, configurable fees, a canonical request fingerprint and
  a deterministic ledger key so a crash-retry never charges twice.
- **Double-entry ledger** — accounts, balances and balanced transactions in
  MySQL (InnoDB), with a zero-sum posting invariant and REST or gRPC
  transports behind the same contract.
- **Legacy bank integration** — a SOAP adapter implementing `IBankGateway`,
  a deterministic bank simulator, typed SOAP faults and an internal REST
  surface for account and transfer operations.
- **Chaos injection** — the simulator can produce upstream faults, malformed
  XML, latency and timeouts on demand, so failure handling is testable.
- **Transactional outbox** — payment events are appended to MongoDB and
  published to Kafka when `KAFKA_ENABLED=true`; without a broker a no-op
  publisher keeps the flow complete.
- **Edge hardening** — Helmet, CORS allow-list, body limits, per-route rate
  limits, validated environment configuration and unversioned health probes.

## Architecture

```
                       ┌──────────────────────┐
   merchant / client ─▶│      api-gateway     │──▶ MongoDB  (merchants, keys,
                       │  auth · keys · pay   │              payments, outbox)
                       └──────────┬───────────┘
                                  │ REST or gRPC
                       ┌──────────▼───────────┐
                       │    ledger-service    │──▶ MySQL (double-entry ledger)
                       │ accounts · journals  │
                       └──────────────────────┘

                       ┌──────────────────────┐
   internal caller ───▶│     bank-worker      │
                       │  neutral bank port   │
                       └──────────┬───────────┘
                                  │ SOAP / XML
                       ┌──────────▼───────────┐
                       │    mock-bank-soap    │
                       │ accounts · chaos     │
                       └──────────────────────┘
```

Redis backs sessions and rate limiting in the gateway. Kafka is an optional
producer target for payment events; the outbox row is the source of truth.

Each application follows the same layering:

```
domain/          entities, value objects, ports (no framework imports)
application/     use cases and services (depend on ports only)
infrastructure/  adapters: Mongo, MySQL, Redis, Kafka, SOAP, gRPC
presentation/    HTTP controllers, DTOs and exception filters
```

## Services

| Service | Default ports | Responsibility |
|---|---|---|
| `api-gateway` | `3000` | Edge API: auth, 2FA, API keys, merchants, payments |
| `ledger-service` | `3001` HTTP · `50051` gRPC | Double-entry ledger and balances |
| `bank-worker` | `3002` | Provider-neutral bank surface over the SOAP adapter |
| `mock-bank-soap` | `4010` health/control · `4011` SOAP | Legacy bank simulator with chaos |

Health is always available unversioned at `GET /health`; business routes live
under `/api/v1`.

## Stack

TypeScript (strict) · NestJS 10 · Bun · MySQL 8 (InnoDB) · MongoDB 7 ·
Redis 7 · Kafka · gRPC + REST · `soap` · Zod · Jest + Supertest ·
Docker Compose (local infrastructure).

## Requirements

- [Bun](https://bun.sh) 1.4+
- Node.js 20+ (Jest and tooling)
- Docker Desktop for the local MongoDB, Redis and MySQL containers

## Quick start

```bash
# 1. Install dependencies
bun install

# 2. Create the local environment file
cp .env.example .env

# 3. Start MongoDB, Redis and MySQL
docker compose -f docker-compose.infra.yml up -d

# 4. Build every service and run the checks
bun run build
bun run typecheck
bun run lint
bun run test
bun run test:e2e
```

Start the services in separate terminals (the simulator and ledger first):

```bash
bun run start:dev:soap      # mock bank:  http://localhost:4010/health
bun run start:dev:ledger    # ledger:    http://localhost:3001/health
bun run start:dev:worker    # worker:    http://localhost:3002/health
bun run start:dev:gateway   # gateway:   http://localhost:3000/health
```

The e2e suites expect the Docker infrastructure to be running. They create
their own test databases and never touch development data.

## Configuration

All configuration is validated at boot by the shared Zod schema in
`libs/common/src/config/env.schema.ts`; an invalid value stops the process
instead of failing at request time. `.env.example` documents every key.

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | Runtime profile; production rejects dev secrets |
| `PORT` | per service | HTTP port (3000/3001/3002/4010) |
| `TRANSPORT_MODE` | `grpc` | Gateway → ledger transport: `grpc` or `rest` |
| `LEDGER_GRPC_URL` | `127.0.0.1:50051` | Ledger gRPC endpoint |
| `LEDGER_HTTP_URL` | `http://127.0.0.1:3001` | Ledger REST endpoint |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/nexapay` | Gateway/worker MongoDB |
| `REDIS_URL` | `redis://127.0.0.1:6379` | Sessions and rate limiting |
| `MYSQL_*` | local container values | Ledger database |
| `KAFKA_ENABLED` | `false` | Opt in to the Kafka producer |
| `PAYMENT_FEE_BPS` | `290` | Platform fee in basis points |
| `PAYMENT_FEE_FIXED_MINOR` | `30` | Fixed fee in minor units |
| `BANK_SOAP_URL` | `http://127.0.0.1:4011/bank/soap` | Adapter WSDL/endpoint |
| `BANK_SOAP_PORT` | `4011` | Simulator SOAP listener |
| `BANK_SOAP_TIMEOUT_MS` | `5000` | Per-call bank deadline |
| `RATE_LIMIT_*` | see `.env.example` | Edge rate-limit budgets |

Secrets (`JWT_ACCESS_SECRET`, `API_KEY_HMAC_SECRET`, `TOTP_ENCRYPTION_KEY`,
`PII_ENCRYPTION_KEY`, `PII_INDEX_SECRET`) have development defaults only so
the sandbox boots; production mode refuses to start while any default is in
use.

## API overview

### Gateway — identity and keys

| Method | Path | Notes |
|---|---|---|
| `POST` | `/api/v1/auth/register` | Create a merchant and owner account |
| `POST` | `/api/v1/auth/login` | Password login; may require TOTP |
| `POST` | `/api/v1/auth/2fa/verify` | Complete a 2FA challenge |
| `POST` | `/api/v1/auth/refresh` | Rotate the refresh token |
| `POST` | `/api/v1/auth/logout` | Revoke the current session |
| `GET` | `/api/v1/auth/me` | Current principal |
| `POST` | `/api/v1/auth/2fa/setup` | Begin TOTP enrolment |
| `POST` | `/api/v1/auth/2fa/confirm` | Confirm and activate TOTP |
| `POST` | `/api/v1/auth/2fa/disable` | Disable TOTP (step-up required) |
| `GET` | `/api/v1/merchants/:merchantId` | Merchant profile |
| `GET` | `/api/v1/admin/merchants` | Admin listing |
| `GET`/`POST` | `/api/v1/merchants/:merchantId/api-keys` | List / create keys |
| `POST` | `/api/v1/merchants/:merchantId/api-keys/:id/rotate` | Rotate a key |
| `DELETE` | `/api/v1/merchants/:merchantId/api-keys/:id` | Revoke a key |
| `GET` | `/api/v1/merchant/me` | Resolve the key's merchant |

### Gateway — payments

| Method | Path | Notes |
|---|---|---|
| `POST` | `/api/v1/payments` | API key + `Idempotency-Key`; `201` new, `200` replay |
| `GET` | `/api/v1/payments` | List the key's payments |
| `GET` | `/api/v1/payments/:paymentId` | Tenant-scoped payment |

A payment request carries `amount` (positive integer minor units as a
string), `currency` (ISO-4217, uppercase), and optional `description`,
`customerReference` and `metadata`. The response includes the priced `fee`
and `net`, the ledger transaction id and a `replayed` flag.

### Ledger — internal

| Method | Path |
|---|---|
| `POST` | `/api/v1/ledger/accounts` |
| `GET` | `/api/v1/ledger/accounts/:merchantId/:accountId` |
| `GET` | `/api/v1/ledger/accounts/:merchantId/:accountId/balance` |
| `POST` | `/api/v1/ledger/transactions` |
| `GET` | `/api/v1/ledger/:merchantId/transactions` |
| `GET` | `/api/v1/ledger/:merchantId/transactions/:transactionId` |

The same operations are exposed over gRPC when `TRANSPORT_MODE=grpc`.

### Bank worker — internal

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/v1/bank/accounts/:accountNumber` | Account snapshot |
| `POST` | `/api/v1/bank/transfers` | Idempotent by `transferId` |
| `GET` | `/api/v1/bank/transfers/:transferId` | Transfer status |

### Mock bank — control plane

| Method | Path | Notes |
|---|---|---|
| `PUT` | `/api/v1/mock-bank/chaos` | `mode` + optional `latencyMs` |
| `GET` | `/api/v1/mock-bank/chaos` | Current chaos settings |
| `POST` | `/api/v1/mock-bank/reset` | Re-seed accounts and clear chaos |
| `GET` | `/api/v1/mock-bank/accounts/:accountNumber` | Inspect a simulated account |

Chaos modes are `none`, `fault` (SOAP fault), `malformed` (invalid XML),
`timeout` (no response) and `latency` (delayed response). The SOAP service
itself exposes `GetAccount`, `SubmitTransfer` and `GetTransferStatus` on
`BANK_SOAP_PORT`.

## Money, idempotency and consistency

- **Exact money.** Amounts are positive integers of minor units held as
  `bigint`; the wire, database and XML formats are strings. Floats, signs,
  zero amounts and lowercase currencies are rejected.
- **Pricing.** `fee = floor(amount × bps / 10000) + fixedMinor`. A fee that
  would consume the whole payment is rejected before anything is posted.
- **Idempotent payments.** A canonical fingerprint of the request detects a
  reused key with a different payload (`409`). MongoDB enforces a unique
  `(merchantId, idempotencyKey)` index, and the ledger key is derived from the
  same pair, so both layers agree without coordination.
- **Balanced journals.** Every ledger transaction debits and credits the same
  total; the ledger rejects anything else. Payment postings debit
  `platform:clearing` and credit `merchant:payable` and `platform:fees`.
- **Tenant isolation.** Merchant-owned documents and ledger rows are always
  queried with the merchant id; cross-tenant reads return `404`.
- **Durable events.** The outbox row is written after the payment is
  committed. A broker failure leaves it pending without failing the charge.

## Testing

```bash
bun run typecheck     # strict TypeScript, no emit
bun run lint          # ESLint + Prettier
bun run test          # unit and integration specs
bun run test:e2e      # all e2e suites (requires Docker infrastructure)
```

Focused e2e suites:

```bash
bun run test:e2e:gateway
bun run test:e2e:ledger
bun run test:e2e:worker
bun run test:e2e:soap
```

The e2e suites boot the real applications: MongoDB, Redis and MySQL are the
local containers; the gateway talks to a real ledger over HTTP/gRPC; the
worker talks to the real SOAP simulator. The bank simulator's chaos modes
cover faults, malformed XML, timeouts and latency without sleeping on random
failures.

## Repository layout

```
apps/api-gateway        edge API, identity, API keys, payments
apps/ledger-service     double-entry ledger (MySQL), REST + gRPC
apps/bank-worker        SOAP adapter and internal bank surface
apps/mock-bank-soap     legacy bank simulator and chaos control API
libs/common             config, health, HTTP bootstrap, shared utilities
libs/contracts          transport interfaces, proto, bank and event contracts
docs/milestones         gate evidence for the delivered milestones
scripts                 monorepo helpers
```

## Documentation

`docs/milestones/` records the scope, verification and design trade-offs of
each delivered increment. `CONTRIBUTING.md` documents the commit convention,
architecture rules and the local gate.

## Security notes

- Authorization is default-deny: routes opt in to public access explicitly.
- Sensitive operations require a recent TOTP step-up.
- Refresh tokens rotate; reuse is detected and the session family is revoked.
- API key secrets are returned once and stored as HMAC digests.
- PII is encrypted at rest and indexed with a keyed blind index.
- The ledger, bank worker and simulator control surfaces are internal and
  must not be exposed to the public internet.
