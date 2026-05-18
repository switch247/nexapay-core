import {
  formatMinorUnits,
  isRetryableLedgerError,
  LedgerErrorCode,
  LedgerTransportError,
  parseMinorUnits,
} from './ledger-transport.interface';

describe('ledger money contract', () => {
  it('round-trips large minor-unit amounts without precision loss', () => {
    const raw = '9223372036854775807'; // BIGINT max
    expect(formatMinorUnits(parseMinorUnits(raw))).toBe(raw);
  });

  it('rejects floats and formatted amounts', () => {
    for (const invalid of ['10.50', '1,000', '12e3', '', ' 10']) {
      expect(() => parseMinorUnits(invalid)).toThrow(LedgerTransportError);
    }
  });

  it('reports the offending field name', () => {
    expect(() => parseMinorUnits('abc', 'entries[0].amount')).toThrow(
      /entries\[0\]\.amount/,
    );
  });
});

describe('ledger error semantics', () => {
  it('marks only transient failures as retryable', () => {
    expect(isRetryableLedgerError(LedgerErrorCode.TRANSPORT_TIMEOUT)).toBe(
      true,
    );
    expect(isRetryableLedgerError(LedgerErrorCode.LOCK_CONTENTION)).toBe(true);
    expect(isRetryableLedgerError(LedgerErrorCode.INSUFFICIENT_FUNDS)).toBe(
      false,
    );
    expect(isRetryableLedgerError(LedgerErrorCode.IDEMPOTENCY_CONFLICT)).toBe(
      false,
    );
  });

  it('carries a machine-readable code for transport mapping', () => {
    const error = new LedgerTransportError(
      LedgerErrorCode.DEADLINE_EXCEEDED,
      'deadline exceeded',
    );
    expect(error.code).toBe(LedgerErrorCode.DEADLINE_EXCEEDED);
    expect(error.name).toBe('LedgerTransportError');
  });
});
