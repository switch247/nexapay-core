import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';
import type {
  CursorPosition,
  WebhookDelivery,
  WebhookEndpoint,
} from '@nexapay/contracts';

import { UpstreamUnavailableError } from '../../domain/errors/domain-error';
import type { WorkerWebhookClient } from '../../domain/ports/webhooks';

export interface RegisterWebhookInput {
  readonly url: string;
  readonly description?: string;
}

export interface WebhookDeliveryPage {
  readonly data: readonly WebhookDelivery[];
  readonly nextCursor?: string;
}

/**
 * HTTP implementation of `WorkerWebhookClient`. Calls the bank-worker's
 * internal webhook endpoints on behalf of the portal. The worker surface is
 * unauthenticated and must not be exposed publicly.
 */
@Injectable()
export class WorkerWebhookHttpClient implements WorkerWebhookClient {
  private readonly logger = new Logger(WorkerWebhookHttpClient.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: ConfigService<Env, true>) {
    this.baseUrl = config
      .get('WORKER_HTTP_URL', { infer: true })
      .replace(/\/+$/, '');
    this.timeoutMs = config.get('WORKER_TIMEOUT_MS', { infer: true });
  }

  async list(merchantId: string): Promise<readonly WebhookEndpoint[]> {
    const response = await this.fetch(
      'GET',
      `/api/v1/worker/webhooks?merchantId=${encodeURIComponent(merchantId)}`,
    );
    return response as WebhookEndpoint[];
  }

  async register(
    merchantId: string,
    input: RegisterWebhookInput,
  ): Promise<{ endpoint: WebhookEndpoint; secret: string }> {
    const response = await this.fetch('POST', '/api/v1/worker/webhooks', {
      merchantId,
      url: input.url,
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
    });

    const body = response as Record<string, unknown>;

    return {
      endpoint: body.endpoint as WebhookEndpoint,
      secret: body.secret as string,
    };
  }

  async remove(merchantId: string, webhookId: string): Promise<void> {
    await this.fetch(
      'DELETE',
      `/api/v1/worker/webhooks/${encodeURIComponent(merchantId)}/${encodeURIComponent(webhookId)}`,
      undefined,
      { expectedStatus: 204 },
    );
  }

  async rotate(
    merchantId: string,
    webhookId: string,
  ): Promise<{ endpoint: WebhookEndpoint; secret: string }> {
    const response = await this.fetch(
      'POST',
      `/api/v1/worker/webhooks/${encodeURIComponent(merchantId)}/${encodeURIComponent(webhookId)}/rotate-secret`,
    );

    const body = response as Record<string, unknown>;

    return {
      endpoint: body.endpoint as WebhookEndpoint,
      secret: body.secret as string,
    };
  }

  async listDeliveries(
    merchantId: string,
    limit: number,
    cursor?: CursorPosition,
  ): Promise<WebhookDeliveryPage> {
    const url = new URL(
      `/api/v1/worker/webhook-deliveries?merchantId=${encodeURIComponent(merchantId)}&limit=${limit}`,
      this.baseUrl,
    );

    if (cursor !== undefined) {
      url.searchParams.set(
        'cursor',
        Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url'),
      );
    }

    const path = url.pathname + url.search;
    const response = await this.fetch('GET', path);

    const body = response as Record<string, unknown>;

    return {
      data: (body.data as WebhookDelivery[]) ?? [],
      nextCursor: body.nextCursor as string | undefined,
    };
  }

  async replay(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDelivery> {
    const response = await this.fetch(
      'POST',
      `/api/v1/worker/webhook-deliveries/${encodeURIComponent(merchantId)}/${encodeURIComponent(deliveryId)}/replay`,
    );

    return response as WebhookDelivery;
  }

  private async fetch(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    payload?: unknown,
    options?: { expectedStatus?: number },
  ): Promise<unknown> {
    const expectedStatus = options?.expectedStatus ?? 200;

    try {
      const response = await globalThis.fetch(`${this.baseUrl}${path}`, {
        method,
        headers:
          payload === undefined || method === 'DELETE'
            ? { accept: 'application/json' }
            : {
                accept: 'application/json',
                'content-type': 'application/json',
              },
        ...(payload === undefined || method === 'DELETE'
          ? {}
          : { body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (response.status !== expectedStatus) {
        const text = await response.text().catch(() => '');
        throw new UpstreamUnavailableError(
          `Worker returned ${response.status}: ${text}`,
        );
      }

      if (response.status === 204) {
        return undefined;
      }

      const text = await response.text();
      return parseJson(text);
    } catch (error) {
      if (error instanceof UpstreamUnavailableError) {
        throw error;
      }

      this.logger.error(
        `Worker webhook request failed: ${method} ${path}`,
        error instanceof Error ? error.stack : String(error),
      );

      throw new UpstreamUnavailableError(
        `Worker webhook request failed: ${method} ${path}`,
      );
    }
  }
}

function parseJson(text: string): unknown {
  if (text.length === 0) {
    return undefined;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
