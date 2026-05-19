import { LedgerErrorCode, LedgerTransportError } from '@nexapay/contracts';

const KNOWN_CODES: ReadonlySet<string> = new Set(
  Object.values(LedgerErrorCode),
);

export function isLedgerErrorCode(value: unknown): value is LedgerErrorCode {
  return typeof value === 'string' && KNOWN_CODES.has(value);
}

/**
 * Re-creates the ledger's typed error from an error payload that crossed the
 * wire. Unknown codes collapse to `INTERNAL` so a transport never leaks a
 * provider-specific failure into the domain.
 */
export function toLedgerTransportError(
  code: unknown,
  message: string,
  cause?: unknown,
): LedgerTransportError {
  if (isLedgerErrorCode(code)) {
    return new LedgerTransportError(code, message, cause);
  }

  return new LedgerTransportError(LedgerErrorCode.INTERNAL, message, cause);
}
