import type { WebhookDelivery } from '../entities/webhook-delivery.entity';

export interface WebhookEndpointRecord {
  readonly webhookId: string;
  readonly merchantId: string;
  readonly url: string;
  readonly description?: string;
  readonly active: boolean;
  readonly secretVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateWebhookEndpointInput {
  readonly webhookId: string;
  readonly merchantId: string;
  readonly url: string;
  readonly description?: string;
  readonly now: Date;
}

export interface WebhookEndpointRepository {
  create(input: CreateWebhookEndpointInput): Promise<WebhookEndpointRecord>;
  listByMerchant(merchantId: string): Promise<WebhookEndpointRecord[]>;
  findActiveByMerchant(merchantId: string): Promise<WebhookEndpointRecord[]>;
  findById(
    merchantId: string,
    webhookId: string,
  ): Promise<WebhookEndpointRecord | null>;
  delete(merchantId: string, webhookId: string): Promise<boolean>;
  incrementSecretVersion(
    merchantId: string,
    webhookId: string,
    now: Date,
  ): Promise<WebhookEndpointRecord | null>;
}

export interface WebhookDeliveryRepository {
  /** Idempotent per `(eventId, webhookId)`; returns the existing row. */
  createIfAbsent(delivery: WebhookDelivery): Promise<WebhookDelivery>;
  save(delivery: WebhookDelivery): Promise<void>;
  /**
   * Leases due deliveries so two dispatcher instances never send the same
   * attempt. Expired leases become claimable again.
   */
  claimDue(
    now: Date,
    limit: number,
    leaseMs: number,
  ): Promise<WebhookDelivery[]>;
  listByMerchant(merchantId: string, limit: number): Promise<WebhookDelivery[]>;
  findById(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDelivery | null>;
}

export interface WebhookSendRequest {
  readonly url: string;
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
}

export interface WebhookSendResult {
  readonly statusCode: number;
  readonly ok: boolean;
}

export interface WebhookSender {
  send(request: WebhookSendRequest): Promise<WebhookSendResult>;
}
