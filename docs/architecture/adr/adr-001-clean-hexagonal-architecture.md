# ADR-001 — Clean / Hexagonal Architecture

**Status:** accepted · **Date:** 2026-05-18 · **Deciders:** platform team

## Context

NexaPay Core is a distributed fintech platform with multiple deployables
(api-gateway, ledger-service, bank-worker, mock-bank-soap) and shared
contracts (libs/common, libs/contracts). Early prototypes risked leaking
infrastructure concerns (ORM models, HTTP clients, Kafka producers) into
business logic, making the system hard to test, hard to swap adapters, and
hard to reason about.

## Decision

Organize every deployable and shared library in Clean / Hexagonal layers:

```
domain/          entities, value objects, ports (no framework imports)
application/     use cases and services (depend on ports only)
infrastructure/  adapters: Mongo, MySQL, Redis, Kafka, SOAP, gRPC
presentation/    HTTP controllers, DTOs, exception filters
```

Rules:
- `domain/` has zero framework imports (no Nest, no Mongoose, no kafkajs).
- `application/` depends on `domain/` ports only.
- `infrastructure/` implements ports; no vendor types above `infrastructure/`.
- `presentation/` stays thin: controllers map DTOs → use cases; exception
  filters map domain errors → HTTP statuses.
- Adapters implement provider-neutral ports (e.g. `ILedgerTransport`,
  `IBankGateway`, `NotificationSender`, `PaymentEventPublisher`) so the
  underlying technology can change without touching application logic.
- Dependencies point inward: `presentation → application → domain ←
  infrastructure`.

## Consequences

- Business logic is framework-agnostic and fast to unit test (no Nest Test
  container needed for domain/application specs).
- Swapping the ledger transport (REST ↔ gRPC) or bank adapter (SOAP → real
  bank) is a configuration decision, not a rewrite.
- Test doubles are straightforward because every external dependency is a port.
- Slightly more boilerplate (ports + adapters) than a direct layered style.

## Alternatives considered

- **Layered monorepo (domain → application → infrastructure → presentation
  with framework in domain):** rejected; couples business logic to Nest/Mongoose
  and makes unit tests slow.
- **Ports-and-adapters with service locator:** rejected; explicit DI via
  NestJS modules is clearer and type-safe.

## Related

- ADR-002 (minor-unit money), ADR-003 (tenant isolation)
