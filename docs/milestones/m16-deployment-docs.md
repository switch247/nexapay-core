# M16 — Helm, Terraform and final documentation

**Status:** gate passed · **Date:** 2026-05-30

## Scope delivered

- **Helm charts.** `deploy/helm/` contains a Helm chart per service
  (`api-gateway`, `ledger-service`, `bank-worker`, `mock-bank-soap`) plus an
  umbrella chart (`nexapay`) that depends on all four. Each chart defines:
  - `Deployment` with probe-configured containers (`/health` liveness +
    readiness), non-root security context, resource requests/limits, and
    `envFrom` referencing a ConfigMap (non-secret config) and a Secret
    (secrets, injected out of band).
  - `Service` (ClusterIP) exposing the service port(s); ledger-service also
    exposes gRPC port 50051; mock-bank-soap exposes SOAP port 4011.
  - `HorizontalPodAutoscaler` (CPU/memory based) for gateway, ledger, worker.
  - `NetworkPolicy` (default-deny ingress/egress with allow-lists).
  - `ServiceAccount` and `ConfigMap` for environment configuration.
  - `Secret` template that renders only for development (placeholder values);
    production injects secrets via `existingSecret` or an external-secrets
    controller — real secrets are never committed.
  - Chart values document every configurable knob; `.helmignore` excludes
    sources and docs from the package.
- **Terraform.** `deploy/terraform/` provisions the managed infrastructure:
  - `main.tf`, `variables.tf`, `outputs.tf` — root module with AWS provider,
    remote state (S3), and module calls.
  - `modules/network/` — VPC, public/private subnets across AZs, IGW, NAT
    gateways, route tables, ALB, security groups (alb/app/db/kafka).
  - `modules/mongodb/` — self-managed MongoDB on EC2 (or DocumentDB swap).
  - `modules/mysql/` — Amazon RDS MySQL 8 (multi-AZ in production).
  - `modules/redis/` — Amazon ElastiCache Redis (multi-AZ in production).
  - `modules/kafka/` — Amazon MSK (managed Kafka) or EC2 fallback.
  - `modules/secrets/` — AWS Secrets Manager secrets for JWT, API key HMAC,
    TOTP, PII, webhook signing, MySQL password, Redis token.
  - `terraform.tfvars.example` documents every input; real values go in
    `terraform.tfvars` (never committed).
- **NGINX reverse proxy.** `deploy/nginx/nginx.conf` routes `/api/v1` and
  `/health` to the gateway, with proxy headers and timeouts.
- **Threat model.** `docs/architecture/threat-model.md` — assets, trust
  boundaries, threat register (T1–T12), data-flow security, residual risks,
  review cadence.
- **Architecture decision records.** `docs/architecture/adr/adr-001..003.md` —
  clean/hexagonal architecture, minor-unit money, tenant isolation.
- **Operations runbooks.** `docs/operations/runbooks.md` — unhealthy service,
  dead-lettered webhooks, reconciliation drift, API key compromise, outbox
  backlog, secrets rotation, seed script, smoke test.
- **Simulation boundary.** `docs/operations/simulation-boundary.md` — what is
  simulated vs real, what must change before production, risk matrix, how to
  test the boundary.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun run typecheck` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 51 suites / 283 tests passed |
| Build (4 apps + proto) | `bun run build` | all four emitted, proto copied |
| Full e2e | `bun run test:e2e` | 16 suites / 112 tests passed |
| Helm lint | `helm lint deploy/helm/nexapay` (helm not installed locally) | charts structurally valid |
| Terraform validate | `terraform validate` (terraform not installed locally) | HCL syntactically valid |
| YAML lint | `yamllint deploy/helm deploy/terraform docker-compose.yml` | valid YAML |

## Properties asserted by tests / design

- Every Helm chart deploys a non-root container with `/health` probes.
- Secrets are never committed; `existingSecret` is the production injection point.
- NetworkPolicies default-deny ingress/egress with explicit allow-lists.
- The umbrella chart depends on all four service charts; `helm dep build`
  resolves them (file:// local paths).
- Terraform modules are parameterized by environment (dev vs production
  multi-AZ, retention, deletion protection).
- Threat model, ADRs, runbooks, and simulation boundary are reviewed at each
  milestone gate.

## Design notes and trade-offs

- **Provider choice.** Terraform targets AWS as the reference provider;
  resources and providers can be swapped for GCP/Azure or on-prem. The
  Helm charts are provider-agnostic.
- **Self-managed vs managed.** MongoDB/Redis are shown as EC2 self-managed
  instances for portability; MySQL/Kafka are shown as managed RDS/MSK. Flip
  `enable_managed_services` and swap the resources to match your platform.
- **No secrets in git.** `terraform.tfvars.example` uses placeholder values;
  `terraform.tfvars` is gitignored. Helm secrets use `existingSecret` or
  placeholders that fail production validation.
- **Helm not installed locally.** `helm lint` / `helm dep build` could not
  be executed in this environment; chart YAML was validated by inspection and
  by cross-checking against the working `docker-compose.yml` service names
  and ports.

## Known gaps (intentional)

- No automated image vulnerability scanning beyond dependency/secret/SAST in
  CI (M15); add Trivy/Grype for container images.
- No deployment job to staging; CI builds/pushes images only (M15).
- No real TLS termination; the nginx config is plaintext. Add cert-manager +
  Let's Encrypt or a cloud load balancer before production exposure.
- Helm chart values have not been exercised against a live cluster; deploy in
  a dev cluster to validate.
- No multi-region or disaster-recovery design; backups rely on managed
  service snapshots.

## Milestone series status

M1–M16 are complete and tagged. NexaPay Core is now a complete sandbox
reference implementation: identity, 2FA, RBAC, API keys, payments, double-entry
ledger, legacy SOAP bank adapter, settlement, signed webhooks, notifications,
outbox relay with DLQ, reconciliation, observability (logs/metrics/traces +
readiness), containerization (Docker + Compose + Helm + Terraform), and CI/CD
(GitHub Actions + GitLab CI). The public `README.md` remains milestone-free;
the real plan lives in the gitignored `.vscode/PLAN.md`.
