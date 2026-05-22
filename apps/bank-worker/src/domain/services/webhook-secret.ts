import { createHmac } from 'node:crypto';

/**
 * Derives a stable per-endpoint signing secret from the master key. The secret
 * is never stored: it is re-derived when signing and returned to the merchant
 * once at creation. Rotating the endpoint increments `version`, which
 * invalidates every previously issued secret without touching the master key.
 */
export function deriveWebhookSecret(
  masterSecret: string,
  merchantId: string,
  webhookId: string,
  version: number,
): string {
  return createHmac('sha256', masterSecret)
    .update(`webhook:${merchantId}:${webhookId}:${version}`, 'utf8')
    .digest('base64url');
}
