import { WebhookDeliveryStatus } from '@nexapay/contracts';

import { WebhookDelivery } from '../../domain/entities/webhook-delivery.entity';
import type {
  WebhookDeliveryRepository,
  WebhookEndpointRepository,
} from '../../domain/ports/webhooks';
import { deriveWebhookSecret } from '../../domain/services/webhook-secret';
import {
  RegisterWebhookUseCase,
  ReplayWebhookDeliveryUseCase,
  RotateWebhookSecretUseCase,
} from './webhooks.use-cases';

const NOW = new Date('2026-05-22T10:00:00.000Z');
const MASTER = 'master-secret-for-tests';

function endpoints(): WebhookEndpointRepository {
  return {
    create: jest.fn(async (input) => ({
      webhookId: input.webhookId,
      merchantId: input.merchantId,
      url: input.url,
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      active: true,
      secretVersion: 1,
      createdAt: NOW,
      updatedAt: NOW,
    })),
    listByMerchant: jest.fn(async () => []),
    findActiveByMerchant: jest.fn(async () => []),
    findById: jest.fn(),
    delete: jest.fn(async () => true),
    incrementSecretVersion: jest.fn(async () => ({
      webhookId: 'webhook-1',
      merchantId: 'merchant-1',
      url: 'https://merchant.example.test/hooks',
      active: true,
      secretVersion: 2,
      createdAt: NOW,
      updatedAt: NOW,
    })),
  };
}

describe('RegisterWebhookUseCase', () => {
  it('returns the derived secret once', async () => {
    const repo = endpoints();
    const useCase = new RegisterWebhookUseCase(
      repo,
      { now: () => NOW },
      {
        masterSecret: MASTER,
      },
    );

    const created = await useCase.execute({
      merchantId: 'merchant-1',
      url: 'https://merchant.example.test/hooks',
    });

    expect(created.secret).toBe(
      deriveWebhookSecret(MASTER, 'merchant-1', created.endpoint.webhookId, 1),
    );
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        merchantId: 'merchant-1',
        url: 'https://merchant.example.test/hooks',
      }),
    );
  });

  it('rejects a non-http or credential-bearing URL', async () => {
    const useCase = new RegisterWebhookUseCase(
      endpoints(),
      {
        now: () => NOW,
      },
      { masterSecret: MASTER },
    );

    await expect(
      useCase.execute({ merchantId: 'merchant-1', url: 'ftp://example.test' }),
    ).rejects.toThrow(/http/);

    await expect(
      useCase.execute({
        merchantId: 'merchant-1',
        url: 'https://user:pass@example.test/hooks',
      }),
    ).rejects.toThrow(/credentials/);
  });
});

describe('RotateWebhookSecretUseCase', () => {
  it('derives a new secret from the incremented version', async () => {
    const useCase = new RotateWebhookSecretUseCase(
      endpoints(),
      {
        now: () => NOW,
      },
      { masterSecret: MASTER },
    );

    const rotated = await useCase.execute('merchant-1', 'webhook-1');

    expect(rotated.endpoint.secretVersion).toBe(2);
    expect(rotated.secret).toBe(
      deriveWebhookSecret(MASTER, 'merchant-1', 'webhook-1', 2),
    );
  });
});

describe('ReplayWebhookDeliveryUseCase', () => {
  function deliveries(delivery: WebhookDelivery): WebhookDeliveryRepository {
    return {
      createIfAbsent: jest.fn(),
      save: jest.fn(async () => undefined),
      claimDue: jest.fn(async () => []),
      listByMerchant: jest.fn(async () => []),
      findById: jest.fn(async () => delivery),
    };
  }

  function delivery(): WebhookDelivery {
    return WebhookDelivery.create({
      deliveryId: 'delivery-1',
      merchantId: 'merchant-1',
      webhookId: 'webhook-1',
      eventId: 'event-1',
      eventType: 'payment.succeeded',
      url: 'https://merchant.example.test/hooks',
      payload: '{}',
      now: NOW,
    });
  }

  it('re-queues a dead-lettered delivery', async () => {
    const dead = delivery().markFailed({
      error: 'boom',
      now: NOW,
      maxAttempts: 1,
      backoffMs: 0,
    });
    const repo = deliveries(dead);
    const useCase = new ReplayWebhookDeliveryUseCase(repo, { now: () => NOW });

    const replayed = await useCase.execute('merchant-1', 'delivery-1');

    expect(replayed.status).toBe(WebhookDeliveryStatus.PENDING);
    expect(replayed.attempts).toBe(0);
    expect(repo.save).toHaveBeenCalled();
  });

  it('refuses to replay a succeeded delivery', async () => {
    const succeeded = delivery().markSucceeded(200, NOW);
    const useCase = new ReplayWebhookDeliveryUseCase(deliveries(succeeded), {
      now: () => NOW,
    });

    await expect(useCase.execute('merchant-1', 'delivery-1')).rejects.toThrow(
      /cannot be replayed/,
    );
  });
});
