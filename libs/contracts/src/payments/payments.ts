import type { ApiKeyEnvironment } from '../identity/identity';

/**
 * Payment lifecycle shared with event consumers (workers, webhook dispatcher).
 *
 * Persisted payments are only ever created after the ledger posting succeeded,
 * so `SUCCEEDED` is the steady state; the other values exist for future
 * asynchronous settlement flows.
 */
export enum PaymentStatus {
  PENDING = 'PENDING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
}

export const PAYMENT_EVENT_TYPES = {
  SUCCEEDED: 'payment.succeeded',
} as const;

export type PaymentEventType =
  (typeof PAYMENT_EVENT_TYPES)[keyof typeof PAYMENT_EVENT_TYPES];

/** Money is an integer string of minor units, never a JSON number. */
export interface PaymentSucceededPayload {
  readonly paymentId: string;
  readonly merchantId: string;
  readonly amount: string;
  readonly currency: string;
  readonly fee: string;
  readonly net: string;
  readonly ledgerTransactionId: string;
  readonly createdAt: string;
  /**
   * `TEST` for sandbox charges, `LIVE` otherwise. Optional on the wire so
   * events produced before M11 (which are all live) remain consumable.
   */
  readonly environment?: ApiKeyEnvironment;
}

/**
 * Wire envelope produced by the gateway outbox and consumed by the worker.
 * `eventId` is the idempotency key: a redelivered message must not settle or
 * notify twice.
 */
export interface PaymentEventEnvelope {
  readonly eventId: string;
  readonly type: PaymentEventType;
  readonly occurredAt: string;
  readonly data: PaymentSucceededPayload;
}

/** Narrowing guard for untrusted broker or HTTP input. */
export function isPaymentEventEnvelope(
  value: unknown,
): value is PaymentEventEnvelope {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  const data = candidate['data'];

  return (
    typeof candidate['eventId'] === 'string' &&
    candidate['eventId'].length > 0 &&
    candidate['type'] === PAYMENT_EVENT_TYPES.SUCCEEDED &&
    typeof candidate['occurredAt'] === 'string' &&
    typeof data === 'object' &&
    data !== null
  );
}
