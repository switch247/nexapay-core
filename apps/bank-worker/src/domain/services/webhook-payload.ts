import type { PaymentEventEnvelope } from '@nexapay/contracts';

/**
 * The exact bytes sent to merchants and signed by the dispatcher. Building it
 * once (instead of re-serialising at send time) guarantees the signature always
 * matches the body, even across retries.
 */
export function buildWebhookPayload(event: PaymentEventEnvelope): string {
  return JSON.stringify({
    eventId: event.eventId,
    type: event.type,
    occurredAt: event.occurredAt,
    data: event.data,
  });
}
