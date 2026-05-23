import type {
  CursorPosition,
  WebhookDelivery,
  WebhookEndpoint,
} from '@nexapay/contracts';

export interface RegisterWebhookInput {
  readonly url: string;
  readonly description?: string;
}

export interface WebhookWithSecret {
  readonly endpoint: WebhookEndpoint;
  /** Returned once by the worker; the gateway never persists it. */
  readonly secret: string;
}

export interface WebhookDeliveryPage {
  readonly data: readonly WebhookDelivery[];
  readonly nextCursor?: string;
}

/**
 * Portal-facing port over the worker's internal webhook surface. The gateway
 * owns user authentication and injects the tenant id; the worker owns endpoint
 * storage, signing secrets, delivery state and replay.
 */
export interface WorkerWebhookClient {
  list(merchantId: string): Promise<readonly WebhookEndpoint[]>;
  register(
    merchantId: string,
    input: RegisterWebhookInput,
  ): Promise<WebhookWithSecret>;
  remove(merchantId: string, webhookId: string): Promise<void>;
  rotate(merchantId: string, webhookId: string): Promise<WebhookWithSecret>;
  listDeliveries(
    merchantId: string,
    limit: number,
    cursor?: CursorPosition,
  ): Promise<WebhookDeliveryPage>;
  replay(merchantId: string, deliveryId: string): Promise<WebhookDelivery>;
}
