# ADR-002 — Minor-Unit Money

**Status:** accepted · **Date:** 2026-05-18 · **Deciders:** platform team

## Context

Financial amounts must never lose precision. JavaScript numbers (IEEE 754
doubles) cannot represent all decimal values exactly (e.g. 0.1 + 0.2 ≠ 0.3),
and floats introduce rounding errors that are unacceptable in a ledger where
every posting must balance to the minor unit.

## Decision

Represent all money as a positive integer of minor units:
- On the wire (JSON, SOAP XML): a string, e.g. `"10000"` for USD 100.00.
- In the domain (`Money` value object): a `bigint`.
- In the database: a string column (preserves BIGINT precision).
- Never a JSON number, never a float, never `Number`.

Validation rules:
- Amounts must match `^\d{1,19}$` (positive integer string).
- Zero and negative amounts are rejected.
- Currency must be a 3-letter uppercase ISO-4217 code.
- `net = amount − fee`; fee must not exceed amount.
- Events validate `amount = fee + net` before any money moves.

Pricing: `fee = floor(amount × bps / 10000) + fixedMinor`.

## Consequences

- No floating-point rounding errors anywhere in the money path.
- Ledger zero-sum invariant is checkable at the minor-unit level.
- SOAP/XML boundary cannot introduce a float (amounts are strings).
- Slightly more client-side complexity (string parsing) but that is correct
  for a financial system.

## Alternatives considered

- **Decimal.js / big.js library:** rejected; adds a dependency and still
  permits non-integer results unless explicitly constrained.
- **SQL NUMERIC/DECIMAL:** rejected for application logic; the DB stores
  strings but the domain still uses `bigint` for arithmetic.

## Related

- ADR-001 (clean architecture), ADR-003 (tenant isolation)
