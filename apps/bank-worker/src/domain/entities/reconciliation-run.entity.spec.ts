import { ReconciliationStatus } from '@nexapay/contracts';

import { ValidationError } from '../../domain/errors/worker-error';
import { ReconciliationRun } from './reconciliation-run.entity';

const NOW = new Date('2026-05-23T10:00:00.000Z');

function createInput(
  overrides: Partial<{
    readonly runId: string;
    readonly startedAt: Date;
    readonly ledgerAccount: string;
    readonly bankAccount: string;
    readonly currency: string;
    readonly settlementCount: number;
  }> = {},
): Parameters<typeof ReconciliationRun.create>[0] {
  return {
    runId: 'rec-001',
    startedAt: NOW,
    ledgerAccount: 'platform:bank',
    bankAccount: '1000000001',
    currency: 'USD',
    settlementCount: 0,
    ...overrides,
  };
}

describe('ReconciliationRun', () => {
  it('creates an in-progress run with ERROR status', () => {
    const run = ReconciliationRun.create(createInput());

    expect(run.runId).toBe('rec-001');
    expect(run.status).toBe(ReconciliationStatus.ERROR);
    expect(run.completedAt).toBeUndefined();
    expect(run.ledgerBalance).toBeUndefined();
    expect(run.isMatched).toBe(false);
    expect(run.isDrifted).toBe(false);
  });

  it('rejects an empty runId', () => {
    expect(() => ReconciliationRun.create(createInput({ runId: '' }))).toThrow(
      ValidationError,
    );
  });

  it('rejects a malformed ledger account', () => {
    expect(() =>
      ReconciliationRun.create(createInput({ ledgerAccount: 'bad account' })),
    ).toThrow(ValidationError);
  });

  it('rejects a bad currency', () => {
    expect(() =>
      ReconciliationRun.create(createInput({ currency: 'usd' })),
    ).toThrow(ValidationError);
  });

  it('completes a matched run', () => {
    const run = ReconciliationRun.create(createInput());
    const completed = run.complete({
      runId: 'rec-001',
      completedAt: new Date('2026-05-23T10:01:00.000Z'),
      status: ReconciliationStatus.MATCHED,
      ledgerBalance: '10000',
      bankBalance: '10000',
      delta: '0',
      matchedCount: 1,
      unmatchedCount: 0,
    });

    expect(completed.status).toBe(ReconciliationStatus.MATCHED);
    expect(completed.completedAt).toEqual(new Date('2026-05-23T10:01:00.000Z'));
    expect(completed.ledgerBalance).toBe('10000');
    expect(completed.bankBalance).toBe('10000');
    expect(completed.delta).toBe('0');
    expect(completed.isMatched).toBe(true);
    expect(completed.isDrifted).toBe(false);
  });

  it('completes a drifted run', () => {
    const run = ReconciliationRun.create(createInput());
    const completed = run.complete({
      runId: 'rec-001',
      completedAt: new Date('2026-05-23T10:01:00.000Z'),
      status: ReconciliationStatus.DRIFTED,
      ledgerBalance: '10000',
      bankBalance: '9900',
      delta: '100',
      mismatchReason: 'Ledger 10000 != bank 9900',
      matchedCount: 0,
      unmatchedCount: 1,
    });

    expect(completed.status).toBe(ReconciliationStatus.DRIFTED);
    expect(completed.isDrifted).toBe(true);
    expect(completed.isMatched).toBe(false);
    expect(completed.mismatchReason).toBe('Ledger 10000 != bank 9900');
  });

  it('refuses to complete an already completed run', () => {
    const run = ReconciliationRun.create(createInput());
    const completed = run.complete({
      runId: 'rec-001',
      completedAt: new Date('2026-05-23T10:01:00.000Z'),
      status: ReconciliationStatus.MATCHED,
      ledgerBalance: '10000',
      bankBalance: '10000',
      delta: '0',
      matchedCount: 1,
      unmatchedCount: 0,
    });

    expect(() =>
      completed.complete({
        runId: 'rec-001',
        completedAt: new Date('2026-05-23T10:02:00.000Z'),
        status: ReconciliationStatus.DRIFTED,
        ledgerBalance: '10000',
        bankBalance: '9900',
        delta: '100',
        matchedCount: 0,
        unmatchedCount: 1,
      }),
    ).toThrow(ValidationError);
  });

  it('rejects non-integer balance strings', () => {
    const run = ReconciliationRun.create(createInput());

    expect(() =>
      run.complete({
        runId: 'rec-001',
        completedAt: new Date('2026-05-23T10:01:00.000Z'),
        status: ReconciliationStatus.MATCHED,
        ledgerBalance: '10.50',
        bankBalance: '10.50',
        delta: '0',
        matchedCount: 1,
        unmatchedCount: 0,
      }),
    ).toThrow(ValidationError);
  });
});
