# ADR-003 — Tenant Isolation

**Status:** accepted · **Date:** 2026-05-18 · **Deciders:** platform team

## Context

NexaPay Core is multi-tenant: every payment, API key, session, webhook, and
ledger row belongs to a merchant. A bug in any query could leak one merchant's
data or money to another. This is both a security and a correctness issue.

## Decision

Tenant isolation is enforced at every layer:

1. **Repository queries always include `merchantId`:** every find/list/query
   on tenant-owned documents adds `merchantId` to the filter. There are no
   unscoped merchant reads.
2. **Composite unique indexes:** `(merchantId, idempotencyKey)` for payments,
   `(merchantId, webhookId)` for webhook deliveries, etc. MongoDB enforces
   uniqueness per tenant.
3. **TenantGuard:** a NestJS guard rejects any request whose principal's
   `merchantId` does not match the route's `merchantId` parameter (admins
   excepted). Defense in depth even if a use case forgets to scope.
4. **Tenant-scoped listings:** `listByMerchant(merchantId, ...)` returns only
   that tenant's rows, ordered deterministically.
5. **Cross-tenant reads return 404:** a merchant querying another merchant's
   payment gets `NOT_FOUND`, not `FORBIDDEN`, to avoid identifier probing.
6. **Ledger accounts are per merchant:** every ledger account and transaction
   is tagged with `merchantId`; settlement posts debit/credit within the same
   merchant's accounts.

## Consequences

- Cross-tenant data leakage is prevented at the repository and guard layers.
- Identifier probing is mitigated (404 instead of 403 for foreign resources).
- Slight query complexity (every query carries `merchantId`).
- Admin operations that genuinely span tenants require an explicit admin
  bypass (role-based).

## Alternatives considered

- **Row-level security in the database:** rejected; not all stores support it
  (MongoDB) and it couples the schema to the access model.
- **Application-level only (no DB indexes):** rejected; indexes provide a
  database-enforced safety net for uniqueness per tenant.

## Related

- ADR-001 (clean architecture), ADR-002 (minor-unit money)
