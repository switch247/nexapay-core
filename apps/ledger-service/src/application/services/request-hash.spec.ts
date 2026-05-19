import { LedgerTransaction } from '../../domain/entities/ledger-transaction';
import { hashTransactionRequest } from './request-hash';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const MERCHANT = '11111111-1111-4111-8111-111111111111';

function transaction(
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
        amount: '100',
        currency: 'USD',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '100',
        currency: 'USD',
      },
    ],
    metadata: { order: 'A', channel: 'api' },
    now: NOW,
    maxEntries: 100,
    ...overrides,
  });
}

describe('hashTransactionRequest', () => {
  it('is stable for the semantically identical request', () => {
    expect(hashTransactionRequest(transaction())).toBe(
      hashTransactionRequest(transaction()),
    );
  });

  it('ignores entry order and metadata key order', () => {
    const reordered = transaction({
      entries: [
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT',
          amount: '100',
          currency: 'USD',
        },
        {
          accountId: 'platform:clearing',
          direction: 'DEBIT',
          amount: '100',
          currency: 'USD',
        },
      ],
      metadata: { channel: 'api', order: 'A' },
    });

    expect(hashTransactionRequest(transaction())).toBe(
      hashTransactionRequest(reordered),
    );
  });

  it('changes when an amount, reference or metadata value changes', () => {
    const base = hashTransactionRequest(transaction());

    expect(
      hashTransactionRequest(
        transaction({
          entries: [
            {
              accountId: 'platform:clearing',
              direction: 'DEBIT',
              amount: '101',
              currency: 'USD',
            },
            {
              accountId: 'merchant:payable',
              direction: 'CREDIT',
              amount: '101',
              currency: 'USD',
            },
          ],
        }),
      ),
    ).not.toBe(base);
    expect(
      hashTransactionRequest(transaction({ reference: 'Other' })),
    ).not.toBe(base);
    expect(
      hashTransactionRequest(
        transaction({ metadata: { order: 'A', channel: 'web' } }),
      ),
    ).not.toBe(base);
  });

  it('is a 64-character hex digest', () => {
    expect(hashTransactionRequest(transaction())).toMatch(/^[0-9a-f]{64}$/);
  });
});
