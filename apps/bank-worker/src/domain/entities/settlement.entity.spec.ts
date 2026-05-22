import { SettlementStatus } from '@nexapay/contracts';

import { Settlement } from './settlement.entity';

const NOW = new Date('2026-05-22T10:00:00.000Z');

function build(): Settlement {
  return Settlement.create({
    settlementId: 'settlement-1',
    paymentId: 'payment-1',
    merchantId: 'merchant-1',
    amount: '9700',
    currency: 'USD',
    now: NOW,
  });
}

describe('Settlement', () => {
  it('starts pending with no attempts', () => {
    const settlement = build();

    expect(settlement.status).toBe(SettlementStatus.PENDING);
    expect(settlement.attempts).toBe(0);
    expect(settlement.createdAt).toEqual(NOW);
  });

  it('rejects a non-integer amount and a bad currency', () => {
    expect(() =>
      Settlement.create({
        settlementId: 'settlement-1',
        paymentId: 'payment-1',
        merchantId: 'merchant-1',
        amount: '97.00',
        currency: 'USD',
        now: NOW,
      }),
    ).toThrow(/minor units/);

    expect(() =>
      Settlement.create({
        settlementId: 'settlement-1',
        paymentId: 'payment-1',
        merchantId: 'merchant-1',
        amount: '9700',
        currency: 'usd',
        now: NOW,
      }),
    ).toThrow(/3-letter/);
  });

  it('increments attempts and completes once', () => {
    const started = build().beginAttempt(NOW);
    expect(started.attempts).toBe(1);

    const completed = started.complete({
      ledgerTransactionId: 'tx-1',
      bankTransferId: 'stl-1',
      bankReference: 'BNK-1',
      now: NOW,
    });

    expect(completed.status).toBe(SettlementStatus.COMPLETED);
    expect(completed.ledgerTransactionId).toBe('tx-1');

    const again = completed.complete({
      ledgerTransactionId: 'tx-2',
      bankTransferId: 'stl-2',
      bankReference: 'BNK-2',
      now: NOW,
    });
    expect(again.ledgerTransactionId).toBe('tx-1');
  });

  it('returns to pending for a retryable failure', () => {
    const failed = build().beginAttempt(NOW).fail({
      failureCode: 'TIMEOUT',
      failureReason: 'bank timed out',
      retryable: true,
      now: NOW,
    });

    expect(failed.status).toBe(SettlementStatus.PENDING);
    expect(failed.failureCode).toBe('TIMEOUT');
  });

  it('dead-letters a business rejection', () => {
    const failed = build().beginAttempt(NOW).fail({
      failureCode: 'NO_PAYOUT_ACCOUNT',
      failureReason: 'missing',
      retryable: false,
      now: NOW,
    });

    expect(failed.status).toBe(SettlementStatus.DEAD_LETTER);
  });

  it('refuses to fail a completed settlement', () => {
    const completed = build().complete({
      ledgerTransactionId: 'tx-1',
      bankTransferId: 'stl-1',
      bankReference: 'BNK-1',
      now: NOW,
    });

    expect(() =>
      completed.fail({
        failureCode: 'X',
        failureReason: 'x',
        retryable: false,
        now: NOW,
      }),
    ).toThrow(/cannot fail/);
  });
});
