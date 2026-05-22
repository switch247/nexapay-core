import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Merchant webhooks use the same shape as most payment providers: an HMAC of
 * `<unix-timestamp>.<raw-body>` sent alongside the timestamp. Signing the
 * timestamp prevents a captured body from being replayed after the tolerance
 * window; the receiver must verify both.
 */
export const WEBHOOK_SIGNATURE_HEADER = 'x-nexapay-signature';
export const WEBHOOK_TIMESTAMP_HEADER = 'x-nexapay-timestamp';
export const WEBHOOK_EVENT_ID_HEADER = 'x-nexapay-event-id';
export const WEBHOOK_EVENT_TYPE_HEADER = 'x-nexapay-event-type';
export const WEBHOOK_DELIVERY_ID_HEADER = 'x-nexapay-delivery-id';
export const WEBHOOK_ATTEMPT_HEADER = 'x-nexapay-attempt';

export const WEBHOOK_SIGNATURE_VERSION = 'v1';
/** Reject signatures older than five minutes. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

export enum WebhookDeliveryStatus {
  PENDING = 'PENDING',
  SUCCEEDED = 'SUCCEEDED',
  DEAD_LETTER = 'DEAD_LETTER',
}

export interface WebhookEndpoint {
  readonly webhookId: string;
  readonly merchantId: string;
  readonly url: string;
  readonly description?: string;
  readonly active: boolean;
  /** Incremented on rotation; the signing secret is derived from it. */
  readonly secretVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WebhookDelivery {
  readonly deliveryId: string;
  readonly merchantId: string;
  readonly webhookId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly status: WebhookDeliveryStatus;
  readonly attempts: number;
  readonly nextAttemptAt: string;
  readonly lastStatusCode?: number;
  readonly lastError?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function webhookSigningPayload(
  timestampSeconds: number,
  body: string,
): string {
  return `${timestampSeconds}.${body}`;
}

export function computeWebhookSignature(
  secret: string,
  timestampSeconds: number,
  body: string,
): string {
  return createHmac('sha256', secret)
    .update(webhookSigningPayload(timestampSeconds, body), 'utf8')
    .digest('hex');
}

export function formatWebhookSignature(
  timestampSeconds: number,
  signature: string,
): string {
  return `t=${timestampSeconds},${WEBHOOK_SIGNATURE_VERSION}=${signature}`;
}

export interface VerifyWebhookSignatureInput {
  readonly secret: string;
  readonly header: string | undefined;
  readonly body: string;
  /** Injected so tests can pin the clock. */
  readonly nowSeconds?: number;
  readonly toleranceSeconds?: number;
}

/**
 * Constant-time verification helper. Exported so merchants (and this
 * repository's tests) share the exact algorithm the dispatcher signs with.
 */
export function verifyWebhookSignature(
  input: VerifyWebhookSignatureInput,
): boolean {
  const header = input.header;

  if (header === undefined) {
    return false;
  }

  const parts = new Map<string, string>();

  for (const segment of header.split(',')) {
    const [key, value] = segment.trim().split('=', 2);

    if (key !== undefined && value !== undefined) {
      parts.set(key, value);
    }
  }

  const timestamp = Number(parts.get('t'));
  const signature = parts.get(WEBHOOK_SIGNATURE_VERSION);

  if (
    !Number.isInteger(timestamp) ||
    timestamp <= 0 ||
    signature === undefined ||
    !/^[0-9a-f]{64}$/.test(signature)
  ) {
    return false;
  }

  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = input.toleranceSeconds ?? WEBHOOK_TOLERANCE_SECONDS;

  if (Math.abs(nowSeconds - timestamp) > tolerance) {
    return false;
  }

  const expected = computeWebhookSignature(input.secret, timestamp, input.body);
  const provided = Buffer.from(signature, 'hex');
  const wanted = Buffer.from(expected, 'hex');

  return provided.length === wanted.length && timingSafeEqual(provided, wanted);
}
