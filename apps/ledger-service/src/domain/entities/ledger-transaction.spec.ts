import {
  CurrencyMismatchError,
  InvalidLedgerRequestError,
  UnbalancedTransactionError,
} from '../errors/ledger-domain.error';
import { Money } from '../value-objects/money';
import { LedgerTransaction } from './ledger-transaction';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const MERCHANT = '11111111-1111-4111-8111-111111111111';

function create(
  overrides: Partial<Parameters<typeof LedgerTransaction.create>[0]> = {},
): LedgerTransaction {
  return LedgerTransaction.create({
    transactionId: '22222222-2222-4222-8222-222222222222',
    merchantId: MERCHANT,
    idempotencyKey: 'charge-0001',
    reference: 'Test charge',
    currency: 'USD',
    entries: [
      {
        accountId: 'platform:clearing',
        direction: 'DEBIT',
        amount: '1050',
        currency: 'USD',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '1020',
        currency: 'USD',
      },
      {
        accountId: 'platform:fees',
        direction: 'CREDIT',
        amount: '30',
        currency: 'USD',
      },
    ],
    now: NOW,
    maxEntries: 100,
    ...overrides,
  });
}

describe('LedgerTransaction', () => {
  it('accepts a balanced multi-entry transaction', () => {
    const transaction = create();

    expect(transaction.entries).toHaveLength(3);
    expect(transaction.currency).toBe('USD');
  });

  it('rejects an unbalanced transaction', () => {
    expect(() =>
      create({
        entries: [
          {
            accountId: 'platform:clearing',
            direction: 'DEBIT',
            amount: '100',
            currency: 'USD',
          },
          {
            accountId: 'merchant:payable',
            direction: 'CREDIT',
            amount: '99',
            currency: 'USD',
          },
        ],
      }),
    ).toThrow(UnbalancedTransactionError);
  });

  it('rejects fewer than two entries', () => {
    expect(() =>
      create({
        entries: [
          {
            accountId: 'platform:clearing',
            direction: 'DEBIT',
            amount: '100',
            currency: 'USD',
          },
        ],
      }),
    ).toThrow(InvalidLedgerRequestError);
  });

  it('rejects zero, negative and float amounts', () => {
    for (const amount of ['0', '-100', '10.5']) {
      expect(() =>
        create({
          entries: [
            {
              accountId: 'platform:clearing',
              direction: 'DEBIT',
              amount,
              currency: 'USD',
            },
            {
              accountId: 'merchant:payable',
              direction: 'CREDIT',
              amount,
              currency: 'USD',
            },
          ],
        }),
      ).toThrow();
    }
  });

  it('rejects mixed currencies', () => {
    expect(() =>
      create({
        entries: [
          {
            accountId: 'platform:clearing',
            direction: 'DEBIT',
            amount: '100',
            currency: 'EUR',
          },
          {
            accountId: 'merchant:payable',
            direction: 'CREDIT',
            amount: '100',
            currency: 'USD',
          },
        ],
      }),
    ).toThrow(CurrencyMismatchError);
  });

  it('sanitises metadata and rejects unsafe keys/values', () => {
    expect(create({ metadata: { order: 'abc' } }).metadata).toEqual({
      order: 'abc',
    });

    expect(() => create({ metadata: { 'bad key': 'x' } })).toThrow(
      InvalidLedgerRequestError,
    );
    expect(() => create({ metadata: { order: 'x'.repeat(201) } })).toThrow(
      InvalidLedgerRequestError,
    );
  });

  it('validates the idempotency key and reference', () => {
    expect(() => create({ idempotencyKey: 'short' })).toThrow(
      InvalidLedgerRequestError,
    );
    expect(() => create({ reference: '   ' })).toThrow(
      InvalidLedgerRequestError,
    );
  });

  it('computes net credit-positive deltas per account', () => {
    const deltas = create().deltasByAccount();

    expect(deltas.get('platform:clearing')?.toMinorUnits()).toBe('-1050');
    expect(deltas.get('merchant:payable')?.toMinorUnits()).toBe('1020');
    expect(deltas.get('platform:fees')?.toMinorUnits()).toBe('30');
  });

  it('keeps Money inside entries (no JS numbers)', () => {
    const [first] = create().entries;

    expect(first?.amount).toBeInstanceOf(Money);
    expect(first?.amount.toMinorUnits()).toBe('1050');
  });
});
