import {
  WEBHOOK_SIGNATURE_HEADER,
  verifyWebhookSignature,
  WebhookDeliveryStatus,
} from '@nexapay/contracts';

import { WebhookDelivery } from '../../domain/entities/webhook-delivery.entity';
import type { WebhookDeliveryRepository } from '../../domain/ports/webhooks';
import type { WebhookEndpointRepository } from '../../domain/ports/webhooks';
import type { WebhookSender } from '../../domain/ports/webhooks';
import { deriveWebhookSecret } from '../../domain/services/webhook-secret';
import {
  WebhookDispatcher,
  type WebhookDispatcherOptions,
} from './webhook-dispatcher.service';

const NOW = new Date('2026-05-22T10:00:00.000Z');
const MASTER_SECRET = 'master-secret-for-tests';

function build(options: Partial<WebhookDispatcherOptions> = {}) {
  const delivery = WebhookDelivery.create({
    deliveryId: 'delivery-1',
    merchantId: 'merchant-1',
    webhookId: 'webhook-1',
    eventId: 'event-1',
    eventType: 'payment.succeeded',
    url: 'https://merchant.example.test/hooks',
    payload: '{"eventId":"event-1"}',
    now: NOW,
  });

  const saved: WebhookDelivery[] = [];
  let endpointExists = true;

  const deliveries: WebhookDeliveryRepository = {
    createIfAbsent: jest.fn(),
    save: jest.fn(async (value: WebhookDelivery) => {
      saved.push(value);
    }),
    claimDue: jest.fn(async () => [delivery]),
    listByMerchant: jest.fn(async () => []),
    findById: jest.fn(),
  };

  const endpoints: WebhookEndpointRepository = {
    create: jest.fn(),
    listByMerchant: jest.fn(async () => []),
    findActiveByMerchant: jest.fn(async () => []),
    findById: jest.fn(async () =>
      endpointExists
        ? {
            webhookId: 'webhook-1',
            merchantId: 'merchant-1',
            url: 'https://merchant.example.test/hooks',
            active: true,
            secretVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
          }
        : null,
    ),
    delete: jest.fn(async () => true),
    incrementSecretVersion: jest.fn(),
  };

  const sender: WebhookSender = {
    send: jest.fn(async () => ({ statusCode: 200, ok: true })),
  };

  const dispatcher = new WebhookDispatcher(
    deliveries,
    endpoints,
    sender,
    {
      now: () => NOW,
    },
    {
      enabled: false,
      intervalMs: 1_000,
      batchSize: 10,
      maxAttempts: 2,
      baseBackoffMs: 100,
      maxBackoffMs: 1_000,
      leaseMs: 30_000,
      masterSecret: MASTER_SECRET,
      ...options,
    },
  );

  return {
    dispatcher,
    deliveries,
    endpoints,
    sender,
    saved,
    removeEndpoint: () => {
      endpointExists = false;
    },
  };
}

describe('WebhookDispatcher', () => {
  it('signs and sends a due delivery', async () => {
    const harness = build();

    await expect(harness.dispatcher.dispatchDue()).resolves.toBe(1);

    const request = (harness.sender.send as jest.Mock).mock.calls[0][0] as {
      url: string;
      body: string;
      headers: Record<string, string>;
    };

    const secret = deriveWebhookSecret(
      MASTER_SECRET,
      'merchant-1',
      'webhook-1',
      1,
    );

    expect(request.url).toBe('https://merchant.example.test/hooks');
    expect(request.body).toBe('{"eventId":"event-1"}');
    expect(
      verifyWebhookSignature({
        secret,
        header: request.headers[WEBHOOK_SIGNATURE_HEADER],
        body: request.body,
        nowSeconds: Math.floor(NOW.getTime() / 1000),
      }),
    ).toBe(true);
    expect(request.headers['x-nexapay-attempt']).toBe('1');

    expect(harness.saved).toHaveLength(1);
    expect(harness.saved[0]?.status).toBe(WebhookDeliveryStatus.SUCCEEDED);
  });

  it('records a non-2xx answer and backs off', async () => {
    const harness = build();
    (harness.sender.send as jest.Mock).mockResolvedValue({
      statusCode: 503,
      ok: false,
    });

    await harness.dispatcher.dispatchDue();

    const failed = harness.saved[0];

    expect(failed?.status).toBe(WebhookDeliveryStatus.PENDING);
    expect(failed?.attempts).toBe(1);
    expect(failed?.lastStatusCode).toBe(503);
    expect(failed?.nextAttemptAt.getTime()).toBe(NOW.getTime() + 100);
  });

  it('records a transport failure and retries', async () => {
    const harness = build();
    (harness.sender.send as jest.Mock).mockRejectedValue(
      new Error('connection refused'),
    );

    await harness.dispatcher.dispatchDue();

    expect(harness.saved[0]?.status).toBe(WebhookDeliveryStatus.PENDING);
    expect(harness.saved[0]?.lastError).toBe('connection refused');
  });

  it('dead-letters a delivery whose endpoint was deleted', async () => {
    const harness = build();
    harness.removeEndpoint();

    await harness.dispatcher.dispatchDue();

    expect(harness.sender.send).not.toHaveBeenCalled();
    expect(harness.saved[0]?.status).toBe(WebhookDeliveryStatus.DEAD_LETTER);
  });

  it('never sends two batches concurrently', async () => {
    const harness = build();

    const [first, second] = await Promise.all([
      harness.dispatcher.dispatchDue(),
      harness.dispatcher.dispatchDue(),
    ]);

    expect(first + second).toBe(1);
    expect(harness.deliveries.claimDue).toHaveBeenCalledTimes(1);
  });
});
