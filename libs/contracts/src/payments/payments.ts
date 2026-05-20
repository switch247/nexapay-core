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
}
