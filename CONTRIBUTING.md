# Contributing

## Commit convention

[Conventional Commits](https://www.conventionalcommits.org/), small commits,
one logical change each. Multiple commits are expected per milestone.

```
feat(ledger): enforce zero-sum posting invariant
test(gateway): cover refresh-token rotation replay
chore(toolchain): pin @nestjs/cli to 10.4.9
docs(milestone): record m06 gate evidence
```

Scopes: `repo`, `toolchain`, `gateway`, `ledger`, `worker`, `soap`, `common`,
`contracts`, `deploy`, `ci`, `docs`.

## Milestone protocol

1. Work only inside the approved milestone scope.
2. Gate locally before reporting: `bun run typecheck && bun run lint && bun run test`
   plus the milestone-specific checks.
3. Record evidence in `docs/milestones/mNN-<name>.md`.
4. Tag the gate commit: `git tag mNN-<name>-gate`.
5. Stop and wait for approval before starting the next milestone.

## Never commit

`.env*` (except `.env.example`), private keys (`*.pem`, `*.key`), Terraform
state or real `*.tfvars`, rendered Kubernetes secrets, generated RSA keypairs,
TOTP seeds, `node_modules/`, `dist/`, `coverage/`.

## Architecture rules

- Clean/Hexagonal: `domain/` has no framework imports; `application/` depends on
  ports only; `infrastructure/` implements ports; `presentation/` maps DTOs.
- Controllers stay thin: validation and mapping only.
- No `any` (`@typescript-eslint/no-explicit-any` is an error).
- Money is an integer number of minor units; never a float.
- Every retryable mutation must be idempotent and tenant-scoped.
