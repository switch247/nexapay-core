import { Inject, Injectable } from '@nestjs/common';

import type {
  CursorPosition,
  WebhookDelivery,
  WebhookEndpoint,
} from '@nexapay/contracts';

import { WORKER_WEBHOOK_CLIENT } from '../../../domain/ports/tokens';
import type { WorkerWebhookClient } from '../../../domain/ports/webhooks';

export interface RegisterPortalWebhookCommand {
  readonly merchantId: string;
  readonly url: string;
  readonly description?: string;
}

export interface RegisterPortalWebhookResult {
  readonly endpoint: WebhookEndpoint;
  /** Returned once by the worker; not stored by the gateway. */
  readonly secret: string;
}

/**
 * Registers a webhook endpoint through the bank-worker's internal surface.
 * The gateway owns tenant scoping and auth; the worker owns storage and
 * signing secrets.
 */
@Injectable()
export class RegisterPortalWebhookUseCase {
  constructor(
    @Inject(WORKER_WEBHOOK_CLIENT)
    private readonly workerWebhooks: WorkerWebhookClient,
  ) {}

  async execute(
    command: RegisterPortalWebhookCommand,
  ): Promise<RegisterPortalWebhookResult> {
    return this.workerWebhooks.register(command.merchantId, {
      url: command.url,
      ...(command.description !== undefined
        ? { description: command.description }
        : {}),
    });
  }
}

@Injectable()
export class ListPortalWebhooksUseCase {
  constructor(
    @Inject(WORKER_WEBHOOK_CLIENT)
    private readonly workerWebhooks: WorkerWebhookClient,
  ) {}

  async execute(merchantId: string): Promise<readonly WebhookEndpoint[]> {
    return this.workerWebhooks.list(merchantId);
  }
}

@Injectable()
export class DeletePortalWebhookUseCase {
  constructor(
    @Inject(WORKER_WEBHOOK_CLIENT)
    private readonly workerWebhooks: WorkerWebhookClient,
  ) {}

  async execute(merchantId: string, webhookId: string): Promise<void> {
    await this.workerWebhooks.remove(merchantId, webhookId);
  }
}

@Injectable()
export class RotatePortalWebhookSecretUseCase {
  constructor(
    @Inject(WORKER_WEBHOOK_CLIENT)
    private readonly workerWebhooks: WorkerWebhookClient,
  ) {}

  async execute(
    merchantId: string,
    webhookId: string,
  ): Promise<{ endpoint: WebhookEndpoint; secret: string }> {
    return this.workerWebhooks.rotate(merchantId, webhookId);
  }
}

export interface ListPortalWebhookDeliveriesResult {
  readonly data: readonly WebhookDelivery[];
  readonly nextCursor?: string;
}

@Injectable()
export class ListPortalWebhookDeliveriesUseCase {
  constructor(
    @Inject(WORKER_WEBHOOK_CLIENT)
    private readonly workerWebhooks: WorkerWebhookClient,
  ) {}

  async execute(
    merchantId: string,
    limit: number,
    cursor?: CursorPosition,
  ): Promise<ListPortalWebhookDeliveriesResult> {
    return this.workerWebhooks.listDeliveries(merchantId, limit, cursor);
  }
}

@Injectable()
export class ReplayPortalWebhookDeliveryUseCase {
  constructor(
    @Inject(WORKER_WEBHOOK_CLIENT)
    private readonly workerWebhooks: WorkerWebhookClient,
  ) {}

  async execute(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDelivery> {
    return this.workerWebhooks.replay(merchantId, deliveryId);
  }
}
