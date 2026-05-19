# NexaPay Core

Distributed **payment gateway and merchant developer platform** — a sandbox
reference implementation of a fintech aggregator: merchant onboarding, API key
management, payments routed through a legacy **SOAP/XML bank adapter**,
**double-entry** accounting in MySQL, and **HMAC-signed webhooks** delivered
through Kafka with retries and a dead-letter topic.

> **Simulation only.** No live banking connection, no real money movement, no
> PCI-DSS or KYC certification. The "bank" is a local chaos-injecting SOAP
> simulator. See `docs/` (added in the documentation milestone) for the full
> threat model and simulation boundary.

## Stack

TypeScript (strict) · NestJS 10 monorepo · Bun runtime · MySQL (InnoDB) ·
MongoDB · Redis · Kafka · gRPC + REST (switchable) · Jest + Supertest ·
Docker Compose · Helm · Terraform · GitHub Actions + GitLab CI.

## Layout

```
apps/api-gateway      edge API, auth, developer portal, payments
apps/ledger-service   double-entry ledger (MySQL), gRPC + REST
apps/bank-worker      SOAP adapter, Kafka consumers, reconciliation
apps/mock-bank-soap   legacy bank simulator with chaos injection
libs/common           config, health, logging, locks, shared infrastructure
libs/contracts        transport interfaces, proto contracts, event schemas
deploy/               Helm chart + Terraform (later milestones)
```

Each application follows Clean/Hexagonal layering:
`domain/` · `application/` · `infrastructure/` · `presentation/`.

## Requirements

- Bun 1.4+
- Node.js 20+ (Jest / tooling)
- Docker Desktop (for the local stack, from the containerization milestone)

## Quick start (development)

```bash
bun install
cp .env.example .env          # optional for M1
bun run build                 # build all four services
bun run lint
bun run test                  # unit tests
bun run test:e2e              # Supertest e2e against real Mongo/Redis
bun run start:dev:gateway     # http://localhost:3000/health
```

## Milestones

| # | Milestone | Status |
|---|---|---|
| M1 | Monorepo foundation, toolchain lock, shared libs | ✅ |
| M2 | Identity, sessions, RBAC | ✅ |
| M3 | TOTP 2FA, authorization hardening | ✅ |
| M4 | Merchant API keys | ✅ |
| M5 | Payload encryption, HTTP hardening, rate limits | ✅ |
| M6 | Ledger core (MySQL double entry) | ✅ |
| M7 | Switchable gRPC/REST transport | ✅ |
| M8 | Payments, Kafka producer | ⏳ |
| M9 | Mock SOAP bank + adapter | ⏳ |
| M10 | Settlement, webhooks, notifications, DLT | ⏳ |
| M11 | Developer portal & sandbox | ⏳ |
| M12 | Reconciliation worker | ⏳ |
| M13 | Observability hardening | ⏳ |
| M14 | Docker Compose one-command stack | ⏳ |
| M15 | Dual CI/CD + security scanning | ⏳ |
| M16 | Helm, Terraform, documentation | ⏳ |

Gate evidence for each milestone lives in `docs/milestones/`.
