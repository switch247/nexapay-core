import { createHash } from 'node:crypto';

export interface PaymentRequestFingerprintInput {
  readonly merchantId: string;
  readonly idempotencyKey: string;
  readonly amount: string;
  readonly currency: string;
  readonly description?: string;
  readonly customerReference?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

/**
 * Canonical fingerprint of a create-payment request. Metadata key order is
 * irrelevant; changing any economically meaningful field under the same
 * idempotency key is a conflict rather than a replay.
 */
export function hashPaymentRequest(
  input: PaymentRequestFingerprintInput,
): string {
  const metadata = Object.fromEntries(
    Object.entries(input.metadata ?? {}).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  );

  const canonical = JSON.stringify({
    merchantId: input.merchantId,
    idempotencyKey: input.idempotencyKey,
    amount: input.amount,
    currency: input.currency,
    description: input.description ?? null,
    customerReference: input.customerReference ?? null,
    metadata,
  });

  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
