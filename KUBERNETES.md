# Kubernetes & Helm Testing Guide — NexaPay Core

**Status:** draft · **Date:** 2026-05-30

This guide walks through deploying NexaPay Core on a local Kubernetes cluster
(Kind, minikube, or Docker Desktop) using the Helm charts, then testing it end
to end with observability (Prometheus + Grafana) and visualization tools
(k9s, Lens).

## Prerequisites

| Tool | Version | Purpose |
|---|---|---|
| `kubectl` | 1.28+ | Cluster CLI |
| `helm` | 3.12+ | Package manager |
| `kind` | 0.20+ | Local K8s cluster (or minikube / Docker Desktop) |
| `docker` | 24+ | Image builds |
| `bun` | 1.4.2 | App builds (optional; charts use prebuilt images) |
| `curl`, `jq` | any | API testing |
| `k9s` | optional | Terminal UI for cluster visualization |
| `lens` | optional | Desktop GUI for cluster visualization |

## Step 0 — Start a local cluster

### Kind (recommended)

```bash
# Create a kind cluster with a registry and port mapping
cat <<EOF > kind-config.yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
  - role: control-plane
    extraPortMappings:
      - containerPort: 30000
        hostPort: 30000
        listenAddress: "0.0.0.0"
EOF
kind create cluster --config kind-config.yaml
```

Verify:

```bash
kubectl cluster-info
kubectl get nodes
```

### Docker Desktop

Enable Kubernetes in Docker Desktop Settings → Kubernetes, then:

```bash
kubectl cluster-info
```

## Step 1 — Build and load container images

NexaPay Helm charts reference images at `ghcr.io/nexapay/nexapay-core/<service>`.
For a local cluster without a registry, build locally and load into kind:

```bash
# Build all four app images
bun run build:gateway
bun run build:ledger
bun run build:worker
bun run build:soap

# The NestJS build emits to dist/; we need Docker images.
# Each app has a Dockerfile (multi-stage: bun builder → node runner).
docker build -t nexapay-api-gateway:local -f apps/api-gateway/Dockerfile .
docker build -t nexapay-ledger-service:local -f apps/ledger-service/Dockerfile .
docker build -t nexapay-bank-worker:local -f apps/bank-worker/Dockerfile .
docker build -t nexapay-mock-bank-soap:local -f apps/mock-bank-soap/Dockerfile .

# Load into kind
kind load docker-image nexapay-api-gateway:local
kind load docker-image nexapay-ledger-service:local
kind load docker-image nexapay-bank-worker:local
kind load docker-image nexapay-mock-bank-soap:local
```

If you have a registry (e.g. GitHub Container Registry), push instead:

```bash
docker build -t ghcr.io/YOUR_USER/nexapay-core/api-gateway:local -f apps/api-gateway/Dockerfile .
docker push ghcr.io/YOUR_USER/nexapay-core/api-gateway:local
# ... repeat for each service
```

Then override `image.repository` and `image.tag` in Helm values.

## Step 2 — Deploy with Helm

### Option A: Umbrella chart (all services at once)

```bash
# Build dependencies
helm dep build deploy/helm/nexapay

# Install into a dedicated namespace
kubectl create namespace nexapay --dry-run=client -o yaml | kubectl apply -f -

helm install nexapay deploy/helm/nexapay \
  --namespace nexapay \
  --create-namespace \
  --set global.namespace=nexapay \
  --set api-gateway.image.repository=nexapay-api-gateway \
  --set api-gateway.image.tag=local \
  --set api-gateway.image.pullPolicy=Never \
  --set ledger-service.image.repository=nexapay-ledger-service \
  --set ledger-service.image.tag=local \
  --set ledger-service.image.pullPolicy=Never \
  --set bank-worker.image.repository=nexapay-bank-worker \
  --set bank-worker.image.tag=local \
  --set bank-worker.image.pullPolicy=Never \
  --set mock-bank-soap.image.repository=nexapay-mock-bank-soap \
  --set mock-bank-soap.image.tag=local \
  --set mock-bank-soap.image.pullPolicy=Never \
  --set api-gateway.secret.enabled=false \
  --set ledger-service.secret.enabled=false \
  --set bank-worker.secret.enabled=false \
  --set mock-bank-soap.secret.enabled=false
```

### Option B: Individual charts

```bash
helm install nexapay-api-gateway deploy/helm/api-gateway \
  --namespace nexapay --create-namespace \
  --set image.repository=nexapay-api-gateway --set image.tag=local --set image.pullPolicy=Never \
  --set secret.enabled=false

helm install nexapay-ledger-service deploy/helm/ledger-service \
  --namespace nexapay \
  --set image.repository=nexapay-ledger-service --set image.tag=local --set image.pullPolicy=Never \
  --set secret.enabled=false

helm install nexapay-bank-worker deploy/helm/bank-worker \
  --namespace nexapay \
  --set image.repository=nexapay-bank-worker --set image.tag=local --set image.pullPolicy=Never \
  --set secret.enabled=false

helm install nexapay-mock-bank-soap deploy/helm/mock-bank-soap \
  --namespace nexapay \
  --set image.repository=nexapay-mock-bank-soap --set image.tag=local --set image.pullPolicy=Never \
  --set secret.enabled=false
```

### Verify rollout

```bash
kubectl -n nexapay get pods -w
kubectl -n nexapay get svc
```

Expected output (all `Running`):

```
NAME                                      READY   STATUS    RESTARTS   AGE
nexapay-api-gateway-...                   1/1     Running   0          30s
nexapay-ledger-service-...                1/1     Running   0          30s
nexapay-bank-worker-...                   1/1     Running   0          30s
nexapay-mock-bank-soap-...                1/1     Running   0          30s
```

Services:

```
NAME                      TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)                      AGE
nexapay-api-gateway       ClusterIP   10.96.x.x       <none>        3000/TCP                     30s
nexapay-ledger-service    ClusterIP   10.96.x.x       <none>        3001/TCP,50051/TCP           30s
nexapay-bank-worker       ClusterIP   10.96.x.x       <none>        3002/TCP                     30s
nexapay-mock-bank-soap    ClusterIP   10.96.x.x       <none>        4010/TCP,4011/TCP            30s
```

## Step 3 — Port-forward and smoke test

```bash
# Port-forward the gateway
kubectl -n nexapay port-forward svc/nexapay-api-gateway 3000:3000 &
kubectl -n nexapay port-forward svc/nexapay-bank-worker 3002:3002 &
kubectl -n nexapay port-forward svc/nexapay-mock-bank-soap 4010:4010 &
kubectl -n nexapay port-forward svc/nexapay-ledger-service 3001:3001 &
```

### Health checks

```bash
curl -s http://localhost:3000/health | jq
curl -s http://localhost:3001/health | jq
curl -s http://localhost:3002/health | jq
curl -s http://localhost:4010/health | jq
curl -s http://localhost:3000/metrics | head -20
```

Expected health response:

```json
{
  "status": "ok",
  "service": "api-gateway",
  "environment": "production",
  "uptimeSeconds": 12,
  "timestamp": "2026-05-30T10:00:00.000Z",
  "checks": [
    {"name": "mongo", "status": "ok", "latencyMs": 2},
    {"name": "redis", "status": "ok", "latencyMs": 1},
    {"name": "kafka", "status": "ok", "error": null}
  ]
}
```

### End-to-end smoke test

1. **Register a merchant** (the seed script does this; here's the manual flow):

   First enable TOTP step-up (required for API key creation):

   ```bash
   # Register
   curl -s -X POST http://localhost:3000/api/v1/auth/register \
     -H 'Content-Type: application/json' \
     -d '{"businessName":"Test Merchant","email":"owner@example.test","password":"Str0ng-Passw0rd!"}'

   # Login (password)
   curl -s -X POST http://localhost:3000/api/v1/auth/login \
     -H 'Content-Type: application/json' \
     -d '{"email":"owner@example.test","password":"Str0ng-Passw0rd!"}'

   # Enroll 2FA (requires TOTP library; see scripts/seed.sh for full flow)
   # Then login with TOTP to get a step-up token
   # Then create an API key:
   curl -s -X POST http://localhost:3000/api/v1/merchants/<merchantId>/api-keys \
     -H 'Authorization: Bearer <step-up-token>' \
     -H 'Content-Type: application/json' \
     -d '{"name":"test-key","environment":"TEST"}'
   ```

2. **Create a payment** (uses the API key):

   ```bash
   curl -s -X POST http://localhost:3000/api/v1/payments \
     -H 'X-Api-Key: <api-key-secret>' \
     -H 'Idempotency-Key: pay-test-001' \
     -H 'Content-Type: application/json' \
     -d '{"amount":"10000","currency":"USD","description":"Order 1001"}' | jq
   ```

   Expected: `201` with `status: "SUCCEEDED"`, `fee: "320"`, `net: "9680"`, `replayed: false`.

3. **Idempotent replay** (same key, same body):

   ```bash
   curl -s -X POST http://localhost:3000/api/v1/payments \
     -H 'X-Api-Key: <api-key-secret>' \
     -H 'Idempotency-Key: pay-test-001' \
     -H 'Content-Type: application/json' \
     -d '{"amount":"10000","currency":"USD","description":"Order 1001"}' | jq
   ```

   Expected: `200` with `replayed: true`, same `paymentId`, no second journal entry.

4. **Webhook register + delivery:**

   ```bash
   # Register a webhook pointing at httpbin or a local listener
   curl -s -X POST http://localhost:3002/api/v1/worker/webhooks \
     -H 'Content-Type: application/json' \
     -d '{"merchantId":"<merchantId>","url":"https://httpbin.org/post","description":"Test"}' | jq
   ```

   The payment settlement triggers a webhook delivery; check:
   ```bash
   curl -s http://localhost:3002/api/v1/worker/webhook-deliveries?merchantId=<merchantId> | jq
   ```

5. **Reconciliation (sandbox mode):**

   ```bash
   curl -s -X POST http://localhost:3002/api/v1/admin/reconciliation/run | jq
   ```

   Expected: `status: "MATCHED"` when ledger balance == bank balance, or `DRIFTED`
   with a `delta` when they differ.

6. **Chaos injection (mock bank):**

   ```bash
   # Fault mode
   curl -s -X PUT http://localhost:4010/api/v1/mock-bank/chaos \
     -H 'Content-Type: application/json' \
     -d '{"mode":"fault"}' | jq

   # A payment during fault mode → settlement stays PENDING, reconciliation DRIFTED

   # Reset
   curl -s -X POST http://localhost:4010/api/v1/mock-bank/reset | jq
   ```

## Step 4 — Observability stack (Prometheus + Grafana)

Each NexaPay service exposes:
- `GET /health` — liveness + readiness with dependency checks
- `GET /metrics` — OpenMetrics text format (`nexapay_`-prefixed metrics)

### Install Prometheus + Grafana via Helm

```bash
# Add repos
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo add grafana https://grafana.github.io/helm-charts
helm repo update

# Create monitoring namespace
kubectl create namespace monitoring

# Install Prometheus
helm install prometheus prometheus-community/prometheus \
  --namespace monitoring \
  --set server.persistentVolume.enabled=false \
  --set server.scrape_interval=5s

# Install Grafana
helm install grafana grafana/grafana \
  --namespace monitoring \
  --set persistence.enabled=false \
  --set adminUser=admin \
  --set adminPassword=admin
```

### Configure Prometheus to scrape NexaPay services

Create a `ServiceMonitor` or use static scrape configs. Since the services are
in a different namespace, use `scrape_configs`:

```bash
cat <<EOF | kubectl apply -f -
apiVersion: v1
kind: ConfigMap
metadata:
  name: prometheus-nexapay-scrape
  namespace: monitoring
data:
  prometheus.yml: |
    global:
      scrape_interval: 5s
    scrape_configs:
      - job_name: 'kubernetes-pods'
        kubernetes_sd_configs:
          - role: pod
        relabel_configs:
          - source_labels: [__meta_kubernetes_pod_annotation_prometheus_io_scrape]
            action: keep
            regex: true
          - source_labels: [__meta_kubernetes_pod_annotation_prometheus_io_path]
            action: replace
            target_label: __metrics_path__
          - source_labels: [__address__, __meta_kubernetes_pod_annotation_prometheus_io_port]
            action: replace
            target_label: __address__
      - job_name: 'nexapay-services'
        static_configs:
          - targets:
              - 'nexapay-api-gateway.nexapay.svc.cluster.local:3000'
              - 'nexapay-ledger-service.nexapay.svc.cluster.local:3001'
              - 'nexapay-bank-worker.nexapay.svc.cluster.local:3002'
              - 'nexapay-mock-bank-soap.nexapay.svc.cluster.local:4010'
EOF
```

Then update the Prometheus deployment to mount this config, or simpler —
port-forward Prometheus and add targets via the UI.

### Port-forward and access

```bash
kubectl -n monitoring port-forward svc/prometheus-server 9090:80 &
kubectl -n monitoring port-forward svc/grafana 3000:80 &
```

- **Prometheus:** http://localhost:9090 — query metrics like:
  - `nexapay_http_requests_total`
  - `nexapay_payments_total`
  - `nexapay_ledger_postings_total`
  - `nexapay_bank_errors_total`
  - `nexapay_outbox_lag`
  - `nexapay_consumer_lag`
- **Grafana:** http://localhost:3000 (admin/admin) — add Prometheus as a data
  source (`http://prometheus-server.monitoring.svc.cluster.local:9090`) and
  import dashboard IDs (e.g. 10650 for Node Exporter, or create a custom
  NexaPay dashboard).

### Sample Grafana queries

| Panel | PromQL |
|---|---|
| Payment success rate | `sum(rate(nexapay_payments_total{outcome="SUCCEEDED"}[5m])) / sum(rate(nexapay_payments_total[5m]))` |
| HTTP request rate | `sum(rate(nexapay_http_requests_total[5m])) by (route, status)` |
| HTTP latency p99 | `histogram_quantile(0.99, sum(rate(nexapay_http_request_duration_ms_bucket[5m])) by (le, route))` |
| Outbox lag | `nexapay_outbox_lag` |
| Consumer lag | `nexapay_consumer_lag` |
| Bank errors | `sum(rate(nexapay_bank_errors_total[5m])) by (code)` |

## Step 5 — Cluster visualization tools

### k9s (terminal UI)

```bash
# Install
brew install k9s   # macOS
# or
sudo snap install k9s  # Linux

# Run
k9s -n nexapay
```

k9s gives you a real-time terminal view of pods, services, deployments,
replicaSets, and logs. Useful views:
- `pods` — see all NexaPay pods and their restart count
- `svc` — cluster IPs and ports
- `deploy` — deployment rollout status
- `netpol` — network policies (default-deny + allow-lists)
- `:` (command) → `logs nexapay-api-gateway` — stream logs
- `:` → `svc` → `d` — describe service (endpoints, ports)

### Lens (desktop GUI)

1. Download and install [Lens](https://k8slens.dev/).
2. Add your cluster (`kubeconfig` from kind: `kind get kubeconfig-path`).
3. Navigate to the `nexapay` namespace.
4. You'll see a topology view of all deployments, services, and pods with
   real-time status, resource usage (CPU/memory), and log streaming.

### Built-in Kubernetes dashboard

```bash
kubectl apply -f https://raw.githubusercontent.com/kubernetes/dashboard/v2.7.0/aio/deploy/recommended.yaml
kubectl -n kubernetes-dashboard port-forward svc/kubernetes-dashboard 8443:443
```

Access https://localhost:8443 (create a token via a ServiceAccount if needed).

## Step 6 — Testing scenarios on Kubernetes

### Scenario A: End-to-end payment + settlement

1. Port-forward gateway: `kubectl -n nexapay port-forward svc/nexapay-api-gateway 3000:3000`
2. Create a merchant + API key (via seed script or manual API calls).
3. Create a payment: `POST /api/v1/payments` with `Idempotency-Key`.
4. Verify the ledger: `GET /api/v1/ledger/accounts/<merchantId>/merchant:payable/balance?currency=USD`
5. Verify the bank transfer: `GET /api/v1/bank/transfers/<transferId>` on bank-worker.
6. Verify webhook delivery: `GET /api/v1/worker/webhook-deliveries?merchantId=<id>`.
7. Check Prometheus: `nexapay_payments_total{outcome="SUCCEEDED"}` should increment.

### Scenario B: Idempotency (retry safety)

1. Send the same `Idempotency-Key` twice with the same body.
2. Verify: second response has `replayed: true`, same `paymentId`, `200` not `201`.
3. Verify ledger balance unchanged (no double credit).

### Scenario C: Idempotency conflict (same key, different body)

1. Send `Idempotency-Key: pay-test-001` with `amount: 10000`.
2. Send `Idempotency-Key: pay-test-001` with `amount: 20000`.
3. Verify: `409 CONFLICT`, ledger unchanged.

### Scenario D: Webhook dead-letter + replay

1. Register a webhook pointing to a failing endpoint (e.g. `http://127.0.0.1:9999`).
2. Create a payment → webhook delivery goes to `DEAD_LETTER` after
   `WEBHOOK_MAX_ATTEMPTS` (default 5).
3. Fix the endpoint, then replay:
   `POST /api/v1/worker/webhook-deliveries/<merchantId>/<deliveryId>/replay`
4. Verify delivery becomes `SUCCEEDED` with `attempts: 1` (reset).

### Scenario E: Reconciliation drift

1. Run reconciliation: `POST /api/v1/admin/reconciliation/run`.
2. Expect `status: "MATCHED"`, `delta: "0"`.
3. Enable chaos on the mock bank (`mode: fault`), create another payment.
4. Run reconciliation again → expect `status: "DRIFTED"`, non-zero `delta`.
5. Reset chaos, run reconciliation → `MATCHED`.

### Scenario E: Chaos injection

```bash
# Fault mode (bank returns SOAP fault)
curl -s -X PUT http://localhost:4010/api/v1/mock-bank/chaos \
  -d '{"mode":"fault"}' | jq

# Timeout mode (bank hangs)
curl -s -X PUT http://localhost:4010/api/v1/mock-bank/chaos \
  -d '{"mode":"timeout"}' | jq

# Latency mode
curl -s -X PUT http://localhost:4010/api/v1/mock-bank/chaos \
  -d '{"mode":"latency","latencyMs":5000}' | jq

# Reset
curl -s -X POST http://localhost:4010/api/v1/mock-bank/reset | jq
```

## Step 7 — Cleanup

```bash
# Uninstall Helm
helm uninstall nexapay -n nexapay

# Delete namespace
kubectl delete namespace nexapay

# Delete kind cluster
kind delete cluster
```

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `ImagePullBackOff` | Image not loaded into kind | `kind load docker-image <image>:local` |
| `CrashLoopBackOff` | Secret/env misconfiguration | `kubectl logs <pod> --previous` |
| `Connection refused` on `/health` | Service not ready / wrong port | `kubectl get svc` to verify port mapping |
| Metrics not showing in Prometheus | Wrong scrape target | Verify service name: `nexapay-api-gateway.nexapay.svc.cluster.local:3000` |
| Webhook not delivered | Endpoint unreachable / dispatcher disabled | Check `WEBHOOK_DISPATCH_ENABLED=true` and endpoint URL |
| Reconciliation `DRIFTED` | Bank chaos / timing | Check mock-bank chaos mode; wait for retry |

## Files referenced

- `deploy/helm/nexapay/` — umbrella Helm chart
- `deploy/helm/api-gateway/`, `ledger-service/`, `bank-worker/`, `mock-bank-soap/` — per-service charts
- `deploy/terraform/` — Terraform infrastructure (AWS reference)
- `deploy/nginx/nginx.conf` — NGINX reverse proxy config
- `scripts/seed.sh` — seed merchant + API key
- `scripts/smoke-test.sh` — end-to-end smoke test
- `docs/architecture.md` — full architecture and data flows
- `docs/operations/runbooks.md` — operational runbooks
- `docs/operations/simulation-boundary.md` — sandbox vs production boundary
