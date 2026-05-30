# Simulation Boundary — NexaPay Core (M16)

**Status:** draft · **Date:** 2026-05-30

This document defines the boundary between the sandbox simulation and
production behavior. It exists so that operators, testers, and auditors can
tell what is simulated, what is real, and what must change before the platform
handles real money.

## 1. What is simulated

| Component | Simulation | Production replacement |
|---|---|---|
| Bank | `mock-bank-soap`: a deterministic SOAP/XML simulator with seeded accounts and injectable chaos (fault, malformed, timeout, latency). | A real bank / payment processor behind `IBankGateway` (provider-neutral port). |
| Kafka | Disabled by default (`KAFKA_ENABLED=false`). When enabled, no real broker in tests; the outbox relay targets `localhost:9092`. | A managed Kafka cluster (MSK / Confluent) with TLS and ACLs. |
| Notifications | Log adapter (`log-notification.sender`): settlement completed/failed events are written to structured logs, not sent. | An email/SMS provider behind `NotificationSender`. |
| TLS | Plain HTTP inside Docker Compose; no certificate termination. | TLS termination at the ingress (cert-manager + Let's Encrypt or a cloud LB). |
| Deployment | `docker compose` on a single host; Dockerfiles run as non-root but with no resource limits, HPA, or NetworkPolicy enforcement beyond the chart. | Kubernetes with Helm charts; HPA, NetworkPolicy, PodSecurity, secrets via CSI/External Secrets. |
| Database | MySQL 8, MongoDB 7, Redis 7 in Docker containers with default/dev credentials. | Managed RDS / DocumentDB / ElastiCache with IAM authentication and rotation. |

## 2. What is real (even in the sandbox)

- **Money movement:** ledger postings are real double-entry journal entries;
  the zero-sum invariant is enforced. Settlement debits `merchant:payable` and
  credits `platform:bank`, then submits a bank transfer through the adapter.
- **Idempotency:** `Idempotency-Key` and deterministic ledger/bank keys mean
  retries never charge twice — this is enforced, not simulated.
- **API keys:** raw secrets are returned once and stored as HMAC-SHA256
  digests; only the secret holder can authenticate.
- **Signatures:** webhook signatures use real HMAC-SHA256 over
  `<timestamp>.<body>`; verification is constant-time.
- **Audit trail:** every settlement, webhook delivery, processed event, and
  reconciliation run is persisted with a full state machine.

## 3. What must change before production

| Area | Current (sandbox) | Production requirement |
|---|---|---|
| TLS | None (plain HTTP) | Terminate TLS at ingress; HSTS; no plaintext credentials on the wire. |
| Secrets | `.env` with dev defaults; `NODE_ENV=production` rejects them. | External Secrets / Secrets Manager; rotation; no defaults. |
| Database credentials | `root/root` in Docker Compose; `nexapay/nexapay` in tests. | IAM authentication; rotated passwords; least-privilege. |
| Rate limiting | Redis fixed window; fail-open on outage. | Per-customer/per-API-key budgets; alert on near-limit. |
| Observability | Logs, metrics, traces in-process. | Centralized logging (Loki), metrics (Prometheus + Alertmanager), tracing (OTLP/Jaeger). |
| Backup | Docker volumes; no automated backup strategy. | Automated snapshots (RDS/DocumentDB/ElastiCache); restore drills. |
| Release | `docker compose up`; images not signed. | Signed container images; Helm releases; canary deployments; rollback plan. |
| Access control | Internal surfaces unauthenticated (by design, internal-only). | Mutual TLS or service mesh; NetworkPolicy enforced; no public exposure of worker/bank/ledger. |

## 4. Simulation vs production risk matrix

| Risk | In sandbox | In production | Owner |
|---|---|---|---|
| Bank chaos (fault/timeout/latency) | Deterministic, opt-in via control API | None — real bank has its own SLAs; retries/backoff handle transient faults | Platform |
| Duplicate payment | Prevented by idempotency key | Prevented by idempotency key | Platform |
| Lost webhook | Dead-letter + replay endpoint | Dead-letter + replay + alerting on `DEAD_LETTER` count | Platform |
| Ledger/bank drift | Reconciliation detects; no auto-repair | Reconciliation detects; alerting + manual repair | Platform |
| Compromised API key | Revoke + rotate | Revoke + rotate + fraud review | Platform + merchant |
| Secrets in git | `.env.example` only; pre-commit / secret scanning in CI | Secrets Manager; secret scanning; no `.env` in repo | Platform |

## 5. How to test the boundary

1. **Chaos injection (sandbox only):**
   `PUT /api/v1/mock-bank/chaos` with mode `fault`, `malformed`, `timeout`,
   or `latency`. Verify settlements retry and do not double-pay.
2. **Idempotency (sandbox + production):**
   Replay the same `Idempotency-Key` with the same payload; verify one
   journal entry and one bank transfer.
3. **Cross-tenant (sandbox + production):**
   Use merchant B's API key to read merchant A's payment; expect `404`.
4. **Signature verification (sandbox + production):**
   Tamper with a webhook body; verify `verifyWebhookSignature` returns false.
5. **No simulation in production:** the mock bank and chaos control API must
   not be deployed to production clusters.
