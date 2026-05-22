import { parsePaymentEvent } from './payment-event-parser';

const VALID = {
  eventId: 'evt-0123456789abcdef',
  type: 'payment.succeeded',
  occurredAt: '2026-05-22T10:00:00.000Z',
  data: {
    paymentId: 'pay-0123456789abcdef',
    merchantId: 'merchant-1',
    amount: '10000',
    currency: 'USD',
    fee: '300',
    net: '9700',
    ledgerTransactionId: 'tx-1',
    createdAt: '2026-05-22T10:00:00.000Z',
  },
} as const;

describe('parsePaymentEvent', () => {
  it('accepts a well-formed payment.succeeded event', () => {
    const event = parsePaymentEvent(JSON.stringify(VALID));

    expect(event.eventId).toBe(VALID.eventId);
    expect(event.data.net).toBe('9700');
  });

  it('rejects invalid JSON', () => {
    expect(() => parsePaymentEvent('{')).toThrow(/not valid JSON/);
  });

  it('rejects an unsupported event type', () => {
    expect(() =>
      parsePaymentEvent({ ...VALID, type: 'payment.refunded' }),
    ).toThrow(/Unsupported event type/);
  });

  it('rejects an amount that does not equal fee + net', () => {
    expect(() =>
      parsePaymentEvent({
        ...VALID,
        data: { ...VALID.data, amount: '9999' },
      }),
    ).toThrow(/fee \+ net/);
  });

  it('rejects a non-integer money field', () => {
    expect(() =>
      parsePaymentEvent({
        ...VALID,
        data: { ...VALID.data, net: '97.00' },
      }),
    ).toThrow(/minor units/);
  });

  it('rejects a malformed merchant id', () => {
    expect(() =>
      parsePaymentEvent({
        ...VALID,
        data: { ...VALID.data, merchantId: 'no spaces allowed' },
      }),
    ).toThrow(/merchantId/);
  });
});
