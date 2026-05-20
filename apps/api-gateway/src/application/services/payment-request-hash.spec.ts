import { hashPaymentRequest } from './payment-request-hash';

const BASE = {
  merchantId: '11111111-1111-4111-8111-111111111111',
  idempotencyKey: 'charge-00001',
  amount: '10000',
  currency: 'USD',
} as const;

describe('hashPaymentRequest', () => {
  it('is a stable SHA-256 hex digest', () => {
    const hash = hashPaymentRequest(BASE);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashPaymentRequest(BASE)).toBe(hash);
  });

  it('ignores metadata key order', () => {
    const left = hashPaymentRequest({
      ...BASE,
      metadata: { order: 'A', channel: 'web' },
    });
    const right = hashPaymentRequest({
      ...BASE,
      metadata: { channel: 'web', order: 'A' },
    });

    expect(right).toBe(left);
  });

  it('changes when an economically meaningful field changes', () => {
    const base = hashPaymentRequest(BASE);

    expect(hashPaymentRequest({ ...BASE, amount: '10001' })).not.toBe(base);
    expect(hashPaymentRequest({ ...BASE, currency: 'EUR' })).not.toBe(base);
    expect(hashPaymentRequest({ ...BASE, description: 'Order 1' })).not.toBe(
      base,
    );
    expect(hashPaymentRequest({ ...BASE, metadata: { order: 'A' } })).not.toBe(
      base,
    );
  });

  it('distinguishes an absent optional field from an empty one', () => {
    expect(hashPaymentRequest({ ...BASE, description: '' })).not.toBe(
      hashPaymentRequest(BASE),
    );
  });
});
