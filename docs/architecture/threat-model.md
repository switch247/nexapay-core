# Threat Model — NexaPay Core (M16)

**Status:** draft · **Date:** 2026-05-30

This threat model identifies the assets, threats, and mitigations for the
NexaPay Core platform. It is reviewed each milestone and updated as the
attack surface evolves.

## 1. Assets

| Asset | Sensitivity | Owner |
|---|---|---|
| Merchant payment data (amounts, IDs, metadata) | High | Platform |
| Merchant API keys (raw secrets) | Critical | Platform (returned once) |
| Merchant credentials (password hashes, TOTP seeds) | Critical | Platform |
| Ledger journal entries (double-entry postings) | High | Platform |
| Signing secrets (webhook, JWT, API key HMAC) | Critical | Platform |
| PII (emails, names) encrypted at rest | Medium | Platform |
| Bank transfer references and bank account numbers | High | Platform |
| Session / refresh tokens | High | Platform |

## 2. Trust boundaries

- **Browser ↔ API gateway (TLS):** public internet; authenticated via JWT
  sessions or API keys.
- **API gateway ↔ ledger-service (gRPC/REST):** internal network;
  authenticated via mutual TLS or network policy; no end-user credentials.
- **API gateway ↔ bank-worker (HTTP):** internal network; unauthenticated
  worker surface — must not be exposed publicly.
- **Bank-worker ↔ mock-bank-soap (SOAP/HTTP):** internal network; simulator
  chaos API must not reach production.
- **All services ↔ Mongo/Redis/MySQL/Kafka:** internal network; no public
  endpoints.

## 3. Threat register

| ID | Threat | Asset | Impact | Likelihood | Mitigation | Status |
|---|---|---|---|---|---|---|
| T1 | API key theft via logs / network sniffing | API keys | High | Medium | TLS everywhere; keys hashed (HMAC) at rest; short-lived; rotate on suspicion | Implemented |
| T2 | Credential stuffing / password spray | Passwords | High | Medium | bcrypt (configurable rounds); rate limiting on auth endpoints; account lockout | Implemented |
| T3 | TOTP seed disclosure | TOTP seeds | High | Low | AES-256-GCM encryption at rest; blind index for lookups; key in Secrets Manager | Implemented |
| T4 | Ledger double-post / double-spend | Ledger entries | High | Low | Idempotency keys; deterministic ledger keys; zero-sum invariant; unique indexes | Implemented |
| T5 | Webhook signing secret leakage | Webhook secrets | Medium | Medium | Derived (not stored) from master secret + version; master secret in Secrets Manager; rotation supported | Implemented |
| T6 | JWT forgery / token reuse | Sessions | High | Medium | HS256 with strong secret; JTI + refresh token families; reuse detection revokes family; short TTL | Implemented |
| T7 | Tenant cross-read (IDOR) | Merchant data | High | Medium | TenantGuard on every tenant route; repository queries scoped by merchantId; composite indexes | Implemented |
| T8 | Internal worker surface exposed publicly | Settlement / webhooks | High | Low | Worker routes on internal-only host; NetworkPolicy restricts ingress; documented as internal-only | Implemented |
| T9 | Kafka message replay / duplication | Payment events | Medium | Medium | Event id is idempotency key; processed_events claim + lease; outbox relay ack-before-mark | Implemented |
| T10 | Secrets Manager compromise | All secrets | Critical | Low | Least-privilege IAM; encryption at rest (KMS); rotation; no secrets in git | Planned |
| T11 | Supply chain (dependency vulnerability) | All | Medium | Medium | Dependabot / GitHub dependency audit; SCA in CI; pinned versions in bun.lock | Implemented (CI) |
| T12 | Denial of service via rate-limit bypass | Availability | Medium | Medium | Distributed rate limiting (Redis); per-principal/IP buckets; fail-open on Redis outage with logging | Implemented |

## 4. Data flow security

- **Payment creation:** API key → gateway validates → ledger posts (double-entry,
  zero-sum) → payment marked SUCCEEDED → outbox row written → event published
  (inline + relay) → worker settles (ledger DEBIT payable → CREDIT bank) → bank
  transfer → webhook dispatched (signed HMAC).
- Each step is tenant-scoped and idempotent; no step moves money without a
  matching journal entry; no step completes without an audit record.

## 5. Residual risks

- No TLS termination at the ingress in the reference deployment; add a TLS
  reverse proxy (cert-manager + Let's Encrypt) before production exposure.
- No automated reconciliation against bank statements yet (M12 detects balance
  drift only).
- No real email/SMS notification provider; notifications are log-only.

## 6. Review cadence

Reviewed at every milestone gate; updated when new assets, trust boundaries, or
mitigations are introduced.
