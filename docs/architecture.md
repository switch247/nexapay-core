# Architecture — NexaPay Core

**Status:** draft · **Date:** 2026-05-30

This document describes the end-to-end architecture of NexaPay Core: the
logical components, communication paths, data flows, deployment topology, and
the design principles that tie them together. It is the single source of truth
for "how the system works" and is reviewed at every milestone gate.

## 1. Overview

NexaPay Core is a distributed **payment gateway and merchant platform** built
as a sandbox reference implementation of a fintech aggregator. It covers the
full path from merchant onboarding and API-key management through idempotent
payment intake, platform pricing, double-entry accounting, and settlement
through a legacy SOAP/XML bank interface.

The codebase is a strict TypeScript NestJS monorepo organised in Clean/Hexagonal
layers. Money is always exact (integer minor units), every mutation is
tenant-scoped and retry-safe, and the legacy bank is isolated behind a
provider-neutral port.

> **Simulation only.** There is no live banking connection and no real money
> movement. The "bank" is a local SOAP simulator with deterministic chaos
> injection. The project is not PCI-DSS or KYC certified and must not be used
> to process real payments.

## 2. High-level component diagram

```
                                    ┌─────────────────────────────────────┐
                                    │         External Clients            │
                                    │  (browser, mobile, curl, scripts)   │
                                    └──────────────────────┬──────────────┘
                                                           │ HTTPS / HTTP
                                                           │ (TLS in prod)
                                    ┌──────────────────────▼──────────────┐
                                    │         NGINX Ingress               │
                                    │   /api/v1  →  api-gateway:3000      │
                                    │   /health  →  api-gateway:3000      │
                                    └──────────────────────┬──────────────┘
                                                           │ internal
                                    ┌──────────────────────▼──────────────┐
                                    │      api-gateway (port 3000)        │
                                    │  auth · 2FA · API keys · pay ·      │
                                    │  merchants · outbox · health ·      │
                                    │  metrics                            │
                                    └─────────┬───────────┬───────────────┘
                                              │ gRPC        │ HTTP
                                  ┌───────────▼──────┐  ┌───▼─────────────┐
                                  │ ledger-service   │  │ bank-worker     │
                                  │ (3001 HTTP ·     │  │ (3002)          │
                                  │  50051 gRPC)     │  │ SOAP adapter →  │
                                  │  double-entry    │  │ mock-bank-soap  │
                                  │  ledger (MySQL)  │  │ (4010/4011)     │
                                  └───────────┬──────┘  └─────────┬──────┘
                                              │                 │
                                  ┌───────────▼──────┐  ┌──────▼─────────┐
                                  │   MySQL 8        │  │   MongoDB 7     │
                                  │  (double-entry   │  │  (outbox,     │
                                  │   ledger,        │  │   payments,     │
                                  │   accounts)      │  │   keys,         │
                                  │                  │  │   sessions)     │
                                  └──────────────────┘  └────────────────┘
                                              │                 │
                                  ┌───────────▼──────┐  ┌──────▼─────────┐
                                  │   Redis 7        │  │   Kafka (opt)   │
                                  │  (sessions, rate │  │  (payment       │
                                  │   limiting)      │  │   events)       │
                                  └──────────────────┘  └────────────────┘
```

### What each service does

| Service | Ports | Responsibility |
|---|---|---|
| `api-gateway` | `3000` HTTP | Edge API: auth, 2FA, API keys, merchants, payments, outbox relay |
| `ledger-service` | `3001` HTTP · `50051` gRPC | Double-entry ledger and balances (MySQL) |
| `bank-worker` | `3002` HTTP | Provider-neutral bank surface over the SOAP adapter; settlement, webhooks, reconciliation |
| `mock-bank-soap` | `4010` health/control · `4011` SOAP | Legacy bank simulator with deterministic chaos |

### Infrastructure

| Component | Role |
|---|---|
| MongoDB 7 | api-gateway (merchants, keys, payments, outbox, sessions) and bank-worker (settlements, webhooks, reconciliation) |
| Redis 7 | api-gateway (sessions, rate limiting, revocation) |
| MySQL 8 | ledger-service (double-entry journal) |
| Kafka | Optional event backbone for `payment.succeeded` events; outbox row is the source of truth |
| NGINX | Reverse proxy / ingress for production deployments |

## 3. Logical architecture (Clean / Hexagonal)

Every application follows the same layering. Dependencies point **inward**;
nothing in `domain/` imports a framework, and `presentation/` stays thin.

```
domain/          entities, value objects, ports (no framework imports)
application/     use cases and services (depend on ports only)
infrastructure/  adapters: Mongo, MySQL, Redis, Kafka, SOAP, gRPC
presentation/    HTTP controllers, DTOs and exception filters
```

### Key ports (provider-neutral contracts)

| Port | Location | Implementations |
|---|---|---|
| `ILedgerTransport` | `libs/contracts/src/ledger/ledger-transport.interface.ts` | gRPC adapter, REST adapter |
| `IBankGateway` | `libs/contracts/src/banking/banking.ts` | SOAP adapter (mock-bank-soap) |
| `PaymentEventPublisher` | `apps/api-gateway/src/domain/ports/payments.ts` | Kafka publisher, no-op publisher |
| `OutboxRepository` | `apps/api-gateway/src/domain/ports/payments.ts` | MongoDB outbox |
| `PaymentRepository` | `apps/api-gateway/src/domain/ports/payments.ts` | MongoDB payment repository |
| `SettlementRepository` | `apps/bank-worker/src/domain/ports/settlement.ts` | MongoDB settlement repository |
| `ProcessedEventRepository` | `apps/bank-worker/src/domain/ports/settlement.ts` | MongoDB processed-event (idempotency claim) |
| `WebhookEndpointRepository` / `WebhookDeliveryRepository` | `apps/bank-worker/src/domain/ports/webhooks.ts` | MongoDB |
| `NotificationSender` | `apps/bank-worker/src/domain/ports/notifications.ts` | Log adapter |
| `PaymentEventConsumer` | `apps/bank-worker/src/domain/ports/events.ts` | Kafka consumer, no-op consumer |
| `WorkerWebhookClient` | `apps/api-gateway/src/domain/ports/webhooks.ts` | HTTP client to bank-worker |
| `SandboxSimulator` | `apps/api-gateway/src/domain/ports/sandbox.ts` | Mock bank reset client |

### Cross-cutting concerns (in `libs/common`)

| Concern | Location | Implementation |
|---|---|---|
| Structured JSON logging | `libs/common/src/logging/logger.ts` | `NexaLogger` with secret redaction, request-scoped context |
| Distributed tracing | `libs/common/src/tracing/tracer.ts` | `Tracer` with `traceId`/`spanId`/`parentSpanId`, in-memory exporter |
| Prometheus metrics | `libs/common/src/metrics/registry.ts` | Dependency-free OpenMetrics registry (`/metrics`) |
| Health (liveness + readiness) | `libs/common/src/health/` | `HealthController` with dependency checks (Mongo/Redis/MySQL/Kafka) |
| Env validation | `libs/common/src/config/env.schema.ts` | Zod schema; production rejects dev defaults |
| HTTP bootstrap | `libs/common/src/http/configure-app.ts` | Helmet, CORS, body limits, validation pipe, global prefix |

## 4. Data flow: a payment from creation to settlement

```
┌─────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   Client    │────▶│   api-gateway    │────▶│   ledger-service│
│  (API key)  │     │  CreatePayment   │     │  postTransaction│
└─────────────┘     │  (idempotency)   │     │  (double-entry) │
                    └────────┬─────────┘     └────────┬────────┘
                             │                          │
                             │ outbox row               │ journal: clearing→payable+fees
                             ▼                          ▼
                    ┌─────────────────┐     ┌─────────────────┐
                    │   MongoDB       │     │   MySQL         │
                    │  outbox_events  │     │  ledger table   │
                    └────────┬────────┘     └─────────────────┘
                             │
                             │ publish (inline + relay)
                             ▼
                    ┌─────────────────┐     ┌─────────────────┐
                    │   Kafka (opt)   │────▶│  bank-worker    │
                    │ payment.succeeded│    │ ProcessPayment  │
                    └─────────────────┘     │  EventUseCase   │
                                            │  (settlement)   │
                                            └────────┬────────┘
                                                     │
                                                     │ DEBIT payable → CREDIT bank
                                                     ▼
                                            ┌─────────────────┐
                                            │   MySQL         │
                                            │  ledger table   │
                                            └────────┬────────┘
                                                     │
                                                     │ bank.submitTransfer
                                                     ▼
                                            ┌─────────────────┐
                                            │  mock-bank-soap │
                                            │  (SOAP adapter) │
                                            └────────┬────────┘
                                                     │
                                                     │ bankReference
                                                     ▼
                                            ┌─────────────────┐
                                            │  bank-worker    │
                                            │  (settlement    │
                                            │   completed)    │
                                            │  + webhook      │
                                            └────────┬────────┘
                                                     │ signed HMAC
                                                     ▼
                                            ┌─────────────────┐
                                            │   Merchant      │
                                            │   webhook URL   │
                                            └─────────────────┘
```

### Key guarantees

1. **Idempotent payments:** A canonical fingerprint of the request detects a reused `Idempotency-Key` with a different payload (`409 CONFLICT`). MongoDB enforces a unique `(merchantId, idempotencyKey)` index, and the ledger key is derived from the same pair.
2. **Ledger first, bank second:** The ledger posting happens before the bank transfer. Both keys derive from the event id, so a retry replays the idempotent journal entry instead of paying twice.
3. **Event claim with lease:** `processed_events` is claimed for 30 s and completed only after the settlement succeeds. A crash mid-flight becomes claimable again.
4. **Zero-sum journals:** Every ledger transaction debits and credits the same total; the ledger rejects anything else.
5. **Tenant isolation:** Every merchant-owned query includes `merchantId`; cross-tenant reads return `404`.
6. **Exactly-once webhook:** Deliveries are leased before sending; two dispatcher instances never send the same attempt. After `WEBHOOK_MAX_ATTEMPTS` failures the delivery becomes `DEAD_LETTER` and can be replayed.

## 5. Deployment topology

### Local (Docker Compose)

`docker-compose.yml` brings up the entire platform with one command:
- Infrastructure: MongoDB 7, Redis 7, MySQL 8, Kafka 3.9 (Bitnami), optional Kafka UI
- Applications: api-gateway (3000), ledger-service (3001 HTTP + 50051 gRPC), bank-worker (3002), mock-bank-soap (4010 health + 4011 SOAP)
- Reverse proxy: NGINX on port 80 routing `/api/v1` and `/health` to the gateway
- Persistent named volumes for Mongo, Redis, MySQL, Kafka data

### Kubernetes (Helm)

`deploy/helm/` contains a Helm chart per service plus an umbrella chart (`nexapay`):
- **Deployment** per service with `/health` liveness + readiness probes, non-root security context, resource requests/limits, `envFrom` referencing ConfigMap (config) + Secret (secrets)
- **Service** (ClusterIP) per service; ledger-service also exposes gRPC 50051; mock-bank-soap exposes SOAP 4011
- **HorizontalPodAutoscaler** (CPU/memory) for gateway, ledger, worker
- **NetworkPolicy** (default-deny ingress/egress with explicit allow-lists)
- **ServiceAccount** and **ConfigMap** for environment configuration
- **Secret** template renders placeholders only for development; production injects via `existingSecret` or external-secrets controller

### Terraform

`deploy/terraform/` provisions managed infrastructure (AWS reference):
- `modules/network/` — VPC, public/private subnets, IGW, NAT gateways, route tables, ALB, security groups
- `modules/mongodb/` — self-managed MongoDB on EC2 (or DocumentDB swap)
- `modules/mysql/` — Amazon RDS MySQL 8 (multi-AZ in production)
- `modules/redis/` — Amazon ElastiCache Redis (multi-AZ in production)
- `modules/kafka/` — Amazon MSK (managed Kafka)
- `modules/secrets/` — AWS Secrets Manager secrets for JWT, API key HMAC, TOTP, PII, webhook signing, DB password

## 6. Security model

- **Default-deny authorization:** routes opt in to public access explicitly; `@Roles()` allow-list
- **Tenant isolation:** every merchant-owned query includes `merchantId`; cross-tenant reads return `404`
- **Sensitive operations** require a recent TOTP step-up (`@RequireTwoFactor()`)
- **API keys** are returned once and stored as HMAC-SHA256 digests
- **PII** is encrypted at rest (AES-256-GCM) and indexed with a keyed blind index
- **Webhook signatures** are HMAC-SHA256 over `<timestamp>.<raw-body>`, formatted `t=<ts>,v1=<hex>`; verification is constant-time with a 5-minute tolerance
- **Refresh tokens** rotate; reuse is detected and the session family is revoked
- **Ledger, bank worker, and simulator control surfaces** are internal and must not be exposed publicly
- **Production secrets** are rejected when they still carry development defaults (`NODE_ENV=production`)

## 7. Observability

| Concern | Implementation | Endpoint |
|---|---|---|
| Structured logging | JSON lines on stdout; secret/PII redaction; trace/merchant context | stdout |
| Distributed tracing | Span per HTTP request; `X-Trace-Id`/`X-Span-Id` propagation | logged as JSON |
| Prometheus metrics | Counters, gauges, histograms; `nexapay_`-prefixed | `GET /metrics` |
| Health (liveness + readiness) | Dependency checks (Mongo/Redis/MySQL/Kafka) | `GET /health` |

## 8. Directory layout

```
apps/api-gateway        edge API, identity, API keys, payments, outbox relay
apps/ledger-service     double-entry ledger (MySQL), REST + gRPC
apps/bank-worker        settlement, webhooks, reconciliation, SOAP adapter
apps/mock-bank-soap     legacy bank simulator and chaos control API
libs/common             config, health, logging, tracing, metrics, HTTP bootstrap
libs/contracts          transport interfaces, proto, bank, payment, settlement, webhook, pagination contracts
deploy/helm/            Helm charts (4 services + umbrella)
deploy/terraform/       Terraform: VPC, Mongo, MySQL, Redis, Kafka, secrets
deploy/nginx/           NGINX reverse proxy config
docs/                   architecture, ADRs, threat model, runbooks, simulation boundary
docs/milestones/        gate evidence for M1–M16
scripts/                seed.sh, smoke-test.sh
```

## 9. Related documents

- `docs/architecture/adr/adr-001-clean-hexagonal-architecture.md` — layering rules
- `docs/architecture/adr/adr-002-minor-unit-money.md` — exact money model
- `docs/architecture/adr/adr-003-tenant-isolation.md` — tenant-scoped queries
- `docs/architecture/threat-model.md` — assets, threats, mitigations
- `docs/operations/runbooks.md` — operational procedures
- `docs/operations/simulation-boundary.md` — sandbox vs production
- `docs/milestones/m01-...m16-*.md` — gate evidence per milestone
