import { WebhookDeliveryStatus } from '@nexapay/contracts';

import { WebhookDelivery } from './webhook-delivery.entity';

const NOW = new Date('2026-05-22T10:00:00.000Z');

function build(): WebhookDelivery {
  return WebhookDelivery.create({
    deliveryId: 'delivery-1',
    merchantId: 'merchant-1',
    webhookId: 'webhook-1',
    eventId: 'event-1',
    eventType: 'payment.succeeded',
    url: 'https://merchant.example.test/hooks',
    payload: '{"eventId":"event-1"}',
    now: NOW,
  });
}

describe('WebhookDelivery', () => {
  it('starts pending and due immediately', () => {
    const delivery = build();

    expect(delivery.status).toBe(WebhookDeliveryStatus.PENDING);
    expect(delivery.attempts).toBe(0);
    expect(delivery.nextAttemptAt).toEqual(NOW);
  });

  it('marks a success with the status code', () => {
    const succeeded = build().markSucceeded(200, NOW);

    expect(succeeded.status).toBe(WebhookDeliveryStatus.SUCCEEDED);
    expect(succeeded.attempts).toBe(1);
    expect(succeeded.lastStatusCode).toBe(200);
    expect(succeeded.lastError).toBeUndefined();
  });

  it('backs off between attempts and dead-letters at the limit', () => {
    const first = build().markFailed({
      statusCode: 500,
      error: 'boom',
      now: NOW,
      maxAttempts: 2,
      backoffMs: 10,
    });

    expect(first.status).toBe(WebhookDeliveryStatus.PENDING);
    expect(first.attempts).toBe(1);
    expect(first.nextAttemptAt.getTime()).toBe(NOW.getTime() + 10);

    const second = first.markFailed({
      statusCode: 500,
      error: 'boom again',
      now: NOW,
      maxAttempts: 2,
      backoffMs: 20,
    });

    expect(second.status).toBe(WebhookDeliveryStatus.DEAD_LETTER);
    expect(second.attempts).toBe(2);
    expect(second.lastError).toBe('boom again');
  });

  it('replays a dead-lettered delivery from scratch', () => {
    const dead = build().markFailed({
      error: 'boom',
      now: NOW,
      maxAttempts: 1,
      backoffMs: 0,
    });

    const replayed = dead.replay(NOW);

    expect(replayed.status).toBe(WebhookDeliveryStatus.PENDING);
    expect(replayed.attempts).toBe(0);
    expect(replayed.lastError).toBeUndefined();
    expect(replayed.nextAttemptAt).toEqual(NOW);
  });

  it('truncates long provider errors', () => {
    const failed = build().markFailed({
      error: 'x'.repeat(800),
      now: NOW,
      maxAttempts: 5,
      backoffMs: 1,
    });

    expect(failed.lastError).toHaveLength(500);
  });
});
