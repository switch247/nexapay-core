import { ApiKeyEnvironment, PaymentStatus } from '@nexapay/contracts';

import { ValidationError } from '../errors/domain-error';
import { Money } from '../value-objects/money';
import { Payment } from './payment.entity';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const MERCHANT = '11111111-1111-4111-8111-111111111111';
const HASH = 'a'.repeat(64);

function draft(overrides: Record<string, unknown> = {}): Payment {
  return Payment.createDraft({
    paymentId: '22222222-2222-4222-8222-222222222222',
    merchantId: MERCHANT,
    environment: ApiKeyEnvironment.TEST,
    amount: Money.positive('1050', 'USD'),
    fee: Money.positive('30', 'USD'),
    idempotencyKey: 'charge-00001',
    requestHash: HASH,
    now: NOW,
    ...overrides,
  });
}

describe('Payment', () => {
  it('starts pending with a net amount and no ledger reference', () => {
    const payment = draft();

    expect(payment.status).toBe(PaymentStatus.PENDING);
    expect(payment.amount.toMinorUnits()).toBe('1050');
    expect(payment.fee.toMinorUnits()).toBe('30');
    expect(payment.net.toMinorUnits()).toBe('1020');
    expect(payment.ledgerTransactionId).toBeUndefined();
  });

  it('completes when the ledger transaction is attached', () => {
    const completed = draft().withLedgerTransaction('tx-1', NOW);

    expect(completed.status).toBe(PaymentStatus.SUCCEEDED);
    expect(completed.ledgerTransactionId).toBe('tx-1');
    expect(() => completed.withLedgerTransaction('tx-2', NOW)).toThrow(
      ValidationError,
    );
  });

  it('rejects a fee equal to or larger than the amount', () => {
    expect(() =>
      draft({
        amount: Money.positive('100', 'USD'),
        fee: Money.positive('100', 'USD'),
      }),
    ).toThrow(ValidationError);
  });

  it('validates idempotency keys, fingerprints and text fields', () => {
    expect(() => draft({ idempotencyKey: 'short' })).toThrow(ValidationError);
    expect(() => draft({ requestHash: 'not-a-hash' })).toThrow(ValidationError);
    expect(() => draft({ description: 'x'.repeat(201) })).toThrow(
      ValidationError,
    );
    expect(() => draft({ customerReference: 'x'.repeat(121) })).toThrow(
      ValidationError,
    );
  });

  it('sanitises metadata', () => {
    expect(draft({ metadata: { order: 'A' } }).metadata).toEqual({
      order: 'A',
    });
    expect(() => draft({ metadata: { 'bad key': 'x' } })).toThrow(
      ValidationError,
    );
    expect(() => draft({ metadata: { order: 'x'.repeat(201) } })).toThrow(
      ValidationError,
    );
  });

  it('requires matching currencies', () => {
    expect(() =>
      draft({
        fee: Money.positive('30', 'EUR'),
      }),
    ).toThrow(ValidationError);
  });
});
