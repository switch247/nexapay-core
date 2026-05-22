import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { WebhookDeliveryStatus } from '@nexapay/contracts';

import { WebhookDelivery } from '../../domain/entities/webhook-delivery.entity';
import {
  NotFoundError,
  ValidationError,
} from '../../domain/errors/worker-error';
import {
  CLOCK,
  WEBHOOK_DELIVERY_REPOSITORY,
  WEBHOOK_ENDPOINT_REPOSITORY,
  type Clock,
} from '../../domain/ports/tokens';
import type {
  WebhookDeliveryRepository,
  WebhookEndpointRecord,
  WebhookEndpointRepository,
} from '../../domain/ports/webhooks';
import { deriveWebhookSecret } from '../../domain/services/webhook-secret';

const MAX_URL_LENGTH = 2_048;
const MAX_DESCRIPTION = 200;

export interface WebhookSecretOptions {
  readonly masterSecret: string;
}

export interface RegisterWebhookCommand {
  readonly merchantId: string;
  readonly url: string;
  readonly description?: string;
}

export interface WebhookWithSecret {
  readonly endpoint: WebhookEndpointRecord;
  /** Returned once; only a derivation input is stored server-side. */
  readonly secret: string;
}

@Injectable()
export class RegisterWebhookUseCase {
  constructor(
    @Inject(WEBHOOK_ENDPOINT_REPOSITORY)
    private readonly endpoints: WebhookEndpointRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly options: WebhookSecretOptions,
  ) {}

  async execute(command: RegisterWebhookCommand): Promise<WebhookWithSecret> {
    const url = validateUrl(command.url);
    const description = optionalDescription(command.description);
    const endpoint = await this.endpoints.create({
      webhookId: randomUUID(),
      merchantId: command.merchantId,
      url,
      ...(description !== undefined ? { description } : {}),
      now: this.clock.now(),
    });

    return {
      endpoint,
      secret: deriveWebhookSecret(
        this.options.masterSecret,
        endpoint.merchantId,
        endpoint.webhookId,
        endpoint.secretVersion,
      ),
    };
  }
}

@Injectable()
export class ListWebhooksUseCase {
  constructor(
    @Inject(WEBHOOK_ENDPOINT_REPOSITORY)
    private readonly endpoints: WebhookEndpointRepository,
  ) {}

  execute(merchantId: string): Promise<readonly WebhookEndpointRecord[]> {
    return this.endpoints.listByMerchant(merchantId);
  }
}

@Injectable()
export class DeleteWebhookUseCase {
  constructor(
    @Inject(WEBHOOK_ENDPOINT_REPOSITORY)
    private readonly endpoints: WebhookEndpointRepository,
  ) {}

  async execute(merchantId: string, webhookId: string): Promise<void> {
    const deleted = await this.endpoints.delete(merchantId, webhookId);

    if (!deleted) {
      throw new NotFoundError('Webhook endpoint not found');
    }
  }
}

@Injectable()
export class RotateWebhookSecretUseCase {
  constructor(
    @Inject(WEBHOOK_ENDPOINT_REPOSITORY)
    private readonly endpoints: WebhookEndpointRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly options: WebhookSecretOptions,
  ) {}

  async execute(
    merchantId: string,
    webhookId: string,
  ): Promise<WebhookWithSecret> {
    const endpoint = await this.endpoints.incrementSecretVersion(
      merchantId,
      webhookId,
      this.clock.now(),
    );

    if (endpoint === null) {
      throw new NotFoundError('Webhook endpoint not found');
    }

    return {
      endpoint,
      secret: deriveWebhookSecret(
        this.options.masterSecret,
        endpoint.merchantId,
        endpoint.webhookId,
        endpoint.secretVersion,
      ),
    };
  }
}

@Injectable()
export class ListWebhookDeliveriesUseCase {
  constructor(
    @Inject(WEBHOOK_DELIVERY_REPOSITORY)
    private readonly deliveries: WebhookDeliveryRepository,
  ) {}

  execute(
    merchantId: string,
    limit?: number,
  ): Promise<readonly WebhookDelivery[]> {
    const bounded = Math.min(Math.max(limit ?? 50, 1), 200);
    return this.deliveries.listByMerchant(merchantId, bounded);
  }
}

@Injectable()
export class ReplayWebhookDeliveryUseCase {
  constructor(
    @Inject(WEBHOOK_DELIVERY_REPOSITORY)
    private readonly deliveries: WebhookDeliveryRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDelivery> {
    const delivery = await this.deliveries.findById(merchantId, deliveryId);

    if (delivery === null) {
      throw new NotFoundError('Webhook delivery not found');
    }

    if (delivery.status === WebhookDeliveryStatus.SUCCEEDED) {
      throw new ValidationError(
        'A succeeded delivery cannot be replayed; create a new event instead',
      );
    }

    const replayed = delivery.replay(this.clock.now());
    await this.deliveries.save(replayed);

    return replayed;
  }
}

function validateUrl(value: string): string {
  const url = value.trim();

  if (url.length === 0 || url.length > MAX_URL_LENGTH) {
    throw new ValidationError(
      `url must be between 1 and ${MAX_URL_LENGTH} characters`,
    );
  }

  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    throw new ValidationError('url must be an absolute http(s) URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('url must use http or https');
  }

  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new ValidationError('url must not contain credentials');
  }

  return parsed.toString();
}

function optionalDescription(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  const description = value.trim();

  if (description.length === 0 || description.length > MAX_DESCRIPTION) {
    throw new ValidationError(
      `description must be between 1 and ${MAX_DESCRIPTION} characters`,
    );
  }

  return description;
}
