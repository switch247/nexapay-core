# Operations Runbooks — NexaPay Core (M16)

**Status:** draft · **Date:** 2026-05-30

Runbooks for operating the NexaPay Core platform in production. Each runbook
describes symptoms, diagnosis, and remediation for a common operational
scenario.

## 1. Service is unhealthy (health endpoint returns `down`)

### Symptoms
- `GET /health` returns HTTP 503 with `status: "down"`.
- Load balancer stops sending traffic.

### Diagnosis
1. Read the `checks` array in the health response to find the failing
   dependency (mongo, redis, mysql, kafka).
2. Check the corresponding service logs:
   ```
   kubectl logs -l app.kubernetes.io/name=<service> --tail=100
   ```
3. Verify the dependency is reachable from the service's namespace:
   ```
   kubectl exec -it <service-pod> -- nc -zv <dependency-host> <port>
   ```

### Remediation
- **Database down:** fail over to the standby (RDS multi-AZ / DocumentDB
  replica). If unrecoverable, restore from the latest snapshot.
- **Redis down:** the rate-limit guard fails open (logs a warning); restore
  Redis from ElastiCache snapshot or restart the replication group.
- **Kafka down:** the worker falls back to the no-op consumer; the outbox
  relay keeps rows pending. Restore MSK; pending rows publish on recovery.
- **Service crash:** Kubernetes restarts the pod; check the previous
  container's logs (`--previous`) for the crash cause.

## 2. Webhook deliveries are dead-lettering

### Symptoms
- `GET /api/v1/worker/webhook-deliveries?merchantId=<m>` returns
  `status: "DEAD_LETTER"`.
- The merchant reports not receiving webhooks.

### Diagnosis
1. Check `lastError` and `lastStatusCode` on the delivery.
2. `lastStatusCode` ≥ 500 → the merchant endpoint is failing; `lastError`
   contains the transport error.
3. `attempts` ≥ `WEBHOOK_MAX_ATTEMPTS` → the delivery exhausted retries.

### Remediation
- **Endpoint failing:** contact the merchant to fix their endpoint; then
  replay: `POST /api/v1/worker/webhook-deliveries/<m>/<deliveryId>/replay`
  (resets `attempts` to 0).
- **Persistent failure:** leave as `DEAD_LETTER`; the merchant can register
  a new endpoint.

## 3. Settlement drift detected (reconciliation `DRIFTED`)

### Symptoms
- `GET /api/v1/admin/reconciliation/run` returns `status: "DRIFTED"` with a
  non-zero `delta`.
- `mismatchReason` shows ledger vs bank balance mismatch.

### Diagnosis
1. Confirm the ledger balance and bank balance in the run record.
2. Check recent settlements for the merchant: any `PENDING` or `FAILED`
   settlements that should have completed?
3. Check the bank simulator chaos mode (if sandbox): `GET
   /api/v1/mock-bank/chaos`.

### Remediation
- **Bank temporarily down:** the settlement is `PENDING`; the next
  reconciliation run or operator-triggered run retries. No money is lost.
- **Ledger posted but bank transfer failed:** the settlement is `PENDING` or
  `FAILED`. Investigate the bank error; once resolved, re-run settlement for
  the event (idempotent — same `eventId`, same ledger key, same transferId).
- **Actual missing money:** create an incident; do not manually post ledger
  entries without a matching bank-side event.

## 4. API key compromise

### Symptoms
- A merchant reports unauthorized payments.
- Unusual payment volume from a single API key.

### Diagnosis
1. List the merchant's keys:
   `GET /api/v1/merchants/<merchantId>/api-keys`.
2. Identify the compromised key; check its `lastUsedAt`.
3. Check payments created with that key.

### Remediation
1. Revoke the key immediately:
   `DELETE /api/v1/merchants/<merchantId>/api-keys/<keyId>`.
2. Rotate: create a new key and provide the secret to the merchant once.
3. If payments were fraudulent, initiate a reversal/refund process outside
   this platform (not in scope).

## 5. Outbox backlog growing

### Symptoms
- `outbox_lag` metric increasing.
- `payment.succeeded` events not reaching the worker.

### Diagnosis
1. Check Kafka connectivity: `GET /health` on the worker (kafka check).
2. Check the outbox relay logs for publish failures.
3. Query pending outbox rows: `db.outbox_events.find({publishedAt: null})`.

### Remediation
- **Kafka down:** restore Kafka; pending rows publish automatically via the
  relay (ack-before-mark, in order).
- **Publish failing persistently:** inspect the broker error; the relay stops
  the batch on the first failure to preserve per-merchant ordering.

## 6. Secrets rotation

### Symptoms
- A secret (JWT, webhook, API key HMAC) is suspected compromised.

### Diagnosis
1. Identify which secret.
2. Determine blast radius (which tokens/endpoints are affected).

### Remediation
- **JWT secret:** rotate in Secrets Manager; existing access tokens remain
  valid until TTL expires (900 s default). Force re-login if immediate
  revocation is needed.
- **Webhook signing secret:** rotate per-endpoint:
  `POST /api/v1/worker/webhooks/<m>/<w>/rotate-secret` (increments
  `secretVersion`; old signatures fail immediately).
- **API key HMAC:** rotate in Secrets Manager; existing API keys fail
  authentication on next use (hash comparison). Merchants must create new
  keys.

## 7. Seed the sandbox (developer onboarding)

### Symptoms
- A new developer needs a merchant account and API key to test.

### Remediation
1. Ensure Docker infrastructure is running:
   `docker compose -f docker-compose.infra.yml up -d`.
2. Run the seed script:
   ```
   ./scripts/seed.sh http://localhost
   ```
3. The script registers a merchant, logs in, enables TOTP, and creates an
   API key. The secret is printed to stdout — give it to the developer once.

## 8. Run the smoke test

### Symptoms
- Verify the platform is working after a deploy.

### Remediation
```
./scripts/smoke-test.sh http://localhost
```
Checks all health endpoints, the metrics endpoint, and that payments require
authentication.
