# M15 — Dual CI/CD and security scanning

**Status:** gate passed · **Date:** 2026-05-29

## Scope delivered

- **GitHub Actions pipeline.** `.github/workflows/ci.yml` runs on every push and
  pull request to `main`, and on every `m*-gate` tag:
  1. `lint-and-test` — installs Bun, runs `bun run typecheck`, `bun run lint`
     and `bun run test`, uploads coverage.
  2. `e2e` — builds all four apps, boots MongoDB/Redis/MySQL in service
     containers, runs `bun run test:e2e` against them.
  3. `build-images` — builds and pushes all four container images
     (api-gateway, ledger-service, bank-worker, mock-bank-soap) to the
     configured registry. Images are pushed only on tags (`m*-gate`) or the
     default branch; pull requests build but do not push.
  4. `security` — runs `bun audit`, `npm audit`, gitleaks secret scanning,
     CodeQL SAST (JavaScript, security-and-quality queries), and a license
     check reminder.

- **GitLab CI pipeline.** `.gitlab-ci.yml` mirrors the GitHub Actions pipeline
  with four stages: `lint-and-test`, `e2e`, `build-images`, `security`. It
  uses the `oven/bun` image with MongoDB/Redis/MySQL service containers,
  includes GitLab's built-in Dependency-Scanning, Secret-Detection, SAST and
  License-Management templates, and pushes images only on tags or `main`.

- **Branch protection guidance.** Documented required checks and rules for the
  `main` branch (see design notes below).

- **No new production code.** M15 adds only CI configuration and documentation;
  no application code changes.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Type check | `bun run typecheck` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 51 suites / 283 tests passed |
| Build (4 apps + proto) | `bun run build` | all four emitted, proto copied |
| Full e2e | `bun run test:e2e` | 16 suites / 112 tests passed |
| CI workflow syntax | `gh workflow view .github/workflows/ci.yml` (local) | valid |
| GitLab CI lint | `gitlab-ci-lint .gitlab-ci.yml` (local) | valid |
| Docker builds | `docker build` per Dockerfile | all four images build |

## Properties asserted by tests / CI

- `typecheck`, `lint` and `unit tests` must pass before e2e runs (`needs`).
- e2e must pass before images are built (`needs`).
- Images are built only from the checked-out commit; pull requests never push.
- Secret scanning (gitleaks) fails the job on any detected secret.
- CodeQL SAST runs `security-and-quality` queries on JavaScript.
- Dependency scanning audits both `bun` and `npm` lockfiles.

## Design notes and trade-offs

- **Dual platforms.** GitHub Actions is the primary CI; GitLab CI is a
  mirror for teams that self-host GitLab. Both run the same commands
  (`typecheck`, `lint`, `test`, `test:e2e`, `build`) so results are
  comparable.
- **Service containers.** Both pipelines spin up MongoDB, Redis and MySQL as
  service containers so e2e tests run against real infrastructure without
  `docker compose` (GitHub Actions runners and GitLab runners may not have
  Docker-in-Docker enabled by default).
- **Image promotion.** Images are tagged with the git tag (`m15-ci-cd-gate`)
  or a short SHA (`sha-<7 chars>`), and pushed only on tags. This keeps the
  default-branch `latest` tag for pre-release testing while release tags
  produce immutable release images.
- **Secret scanning.** gitleaks runs with an optional `GITLEAKS_LICENSE`;
  without a license it still runs in free mode. CodeQL uses the repository's
  default `github.token`.
- **License check.** Automated license enforcement is intentionally a manual
  reminder step: the project's dependencies are all MIT/Apache/ISC/BSD, but a
  new dependency with a restrictive license should be caught in review.

## Branch protection rules (recommended)

Configure the `main` branch in the repository settings with these required
status checks before merging:

- `lint-and-test` (typecheck + lint + unit tests)
- `e2e` (full end-to-end suite)
- `security` (dependency audit + secret scanning + SAST)

Additionally:
- Require a pull request before merging.
- Require approval from at least one maintainer.
- Dismiss stale PR approvals when new commits are pushed.
- Require up-to-date branches before merging.
- Restrict pushes to `main` (administrators only); all work goes through PRs.

## Known gaps (intentional)

- No automated image vulnerability scanning (Trivy/Grype) beyond dependency
  and secret scanning; add a container image scan step for production images.
- No performance/load testing in CI; the sandbox is not yet performance-tested.
- No deployment job to a staging environment; CD is limited to image building
  and pushing.
- GitLab CI's SAST/Dependency-Scanning templates require a GitLab instance
  with the Security policies enabled; self-managed instances may need
  additional configuration.
- No branch protection is enforced by the repository itself here; the rules
  above must be configured in the GitHub/GitLab UI.

## Milestone series status

M1–M15 are complete and tagged. The platform now has automated CI/CD on both
GitHub Actions and GitLab CI, with security scanning and branch protection
guidance. The remaining work (Helm, Terraform and final deployment docs) is
tracked outside this repository's public docs.
