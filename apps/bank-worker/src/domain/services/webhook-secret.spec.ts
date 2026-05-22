import { buildWebhookPayload } from './webhook-payload';
import { deriveWebhookSecret } from './webhook-secret';

describe('deriveWebhookSecret', () => {
  it('is deterministic for the same endpoint and version', () => {
    const first = deriveWebhookSecret('master', 'merchant-1', 'webhook-1', 1);
    const second = deriveWebhookSecret('master', 'merchant-1', 'webhook-1', 1);

    expect(first).toBe(second);
    expect(first).not.toBe('master');
  });

  it('changes when the version, merchant or webhook changes', () => {
    const base = deriveWebhookSecret('master', 'merchant-1', 'webhook-1', 1);

    expect(
      deriveWebhookSecret('master', 'merchant-1', 'webhook-1', 2),
    ).not.toBe(base);
    expect(
      deriveWebhookSecret('master', 'merchant-2', 'webhook-1', 1),
    ).not.toBe(base);
    expect(
      deriveWebhookSecret('master', 'merchant-1', 'webhook-2', 1),
    ).not.toBe(base);
  });
});

describe('buildWebhookPayload', () => {
  it('serialises the envelope once, in a stable order', () => {
    const payload = buildWebhookPayload({
      eventId: 'event-1',
      type: 'payment.succeeded',
      occurredAt: '2026-05-22T10:00:00.000Z',
      data: {
        paymentId: 'payment-1',
        merchantId: 'merchant-1',
        amount: '10000',
        currency: 'USD',
        fee: '300',
        net: '9700',
        ledgerTransactionId: 'tx-1',
        createdAt: '2026-05-22T10:00:00.000Z',
      },
    });

    expect(payload).toBe(
      '{"eventId":"event-1","type":"payment.succeeded",' +
        '"occurredAt":"2026-05-22T10:00:00.000Z","data":' +
        '{"paymentId":"payment-1","merchantId":"merchant-1",' +
        '"amount":"10000","currency":"USD","fee":"300","net":"9700",' +
        '"ledgerTransactionId":"tx-1",' +
        '"createdAt":"2026-05-22T10:00:00.000Z"}}',
    );
  });
});
