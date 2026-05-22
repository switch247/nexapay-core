import { Injectable } from '@nestjs/common';

import type {
  WebhookSendRequest,
  WebhookSendResult,
  WebhookSender,
} from '../../domain/ports/webhooks';

export interface HttpWebhookSenderOptions {
  readonly timeoutMs: number;
}

/**
 * Sends one webhook attempt. A non-2xx answer is a normal result (the
 * dispatcher records it and retries); only transport failures throw.
 */
@Injectable()
export class HttpWebhookSender implements WebhookSender {
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(
    private readonly options: HttpWebhookSenderOptions,
    fetchImpl: typeof globalThis.fetch = globalThis.fetch,
  ) {
    this.fetchImpl = fetchImpl;
  }

  async send(request: WebhookSendRequest): Promise<WebhookSendResult> {
    const response = await this.fetchImpl(request.url, {
      method: 'POST',
      headers: { ...request.headers },
      body: request.body,
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });

    // Drain the body so the socket can be reused, but never trust its shape.
    await response.text().catch(() => undefined);

    return { statusCode: response.status, ok: response.ok };
  }
}
