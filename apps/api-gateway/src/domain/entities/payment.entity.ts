import { type ApiKeyEnvironment, PaymentStatus } from '@nexapay/contracts';

import { ValidationError } from '../errors/domain-error';
import { type Money } from '../value-objects/money';

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const REQUEST_HASH_PATTERN = /^[0-9a-f]{64}$/;
const MERCHANT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_-]{2,63}$/;
const METADATA_KEY_PATTERN = /^[A-Za-z0-9._-]{1,40}$/;
const MAX_METADATA_ENTRIES = 20;
const MAX_METADATA_VALUE = 200;
const MAX_DESCRIPTION = 200;
const MAX_CUSTOMER_REFERENCE = 120;

export interface PaymentProps {
  readonly paymentId: string;
  readonly merchantId: string;
  /** TEST for sandbox keys, LIVE for production keys. */
  readonly environment: ApiKeyEnvironment;
  readonly amount: Money;
  readonly fee: Money;
  readonly net: Money;
  readonly currency: string;
  readonly status: PaymentStatus;
  readonly idempotencyKey: string;
  /** Canonical fingerprint of the create request, for idempotency conflicts. */
  readonly requestHash: string;
  readonly ledgerTransactionId?: string;
  readonly description?: string;
  readonly customerReference?: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreatePaymentInput {
  readonly paymentId: string;
  readonly merchantId: string;
  readonly environment: ApiKeyEnvironment;
  readonly amount: Money;
  readonly fee: Money;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly description?: string;
  readonly customerReference?: string;
  readonly metadata?: Readonly<Record<string, string>>;
  readonly now: Date;
}

/**
 * A payment is a captured charge: the amount, the platform fee and the net
 * payable to the merchant. It is created as `PENDING`, then completed with the
 * ledger transaction id in the same request that posted it, so a persisted
 * payment always has a matching journal entry.
 */
export class Payment {
  private constructor(private readonly props: PaymentProps) {}

  static createDraft(input: CreatePaymentInput): Payment {
    if (!MERCHANT_PATTERN.test(input.merchantId)) {
      throw new ValidationError('Invalid merchantId');
    }

    if (!IDEMPOTENCY_PATTERN.test(input.idempotencyKey)) {
      throw new ValidationError(
        'Idempotency-Key must be 8-128 characters of [A-Za-z0-9._:-]',
      );
    }

    if (!REQUEST_HASH_PATTERN.test(input.requestHash)) {
      throw new ValidationError('Invalid payment request fingerprint');
    }

    if (input.amount.currency !== input.fee.currency) {
      throw new ValidationError('Fee currency must match the payment currency');
    }

    const net = input.amount.subtract(input.fee);

    if (!net.isPositive()) {
      throw new ValidationError('amount must be greater than the platform fee');
    }

    const description = optionalText(
      input.description,
      'description',
      MAX_DESCRIPTION,
    );
    const customerReference = optionalText(
      input.customerReference,
      'customerReference',
      MAX_CUSTOMER_REFERENCE,
    );

    return new Payment({
      paymentId: input.paymentId,
      merchantId: input.merchantId,
      environment: input.environment,
      amount: input.amount,
      fee: input.fee,
      net,
      currency: input.amount.currency,
      status: PaymentStatus.PENDING,
      idempotencyKey: input.idempotencyKey,
      requestHash: input.requestHash,
      metadata: sanitizeMetadata(input.metadata),
      createdAt: input.now,
      updatedAt: input.now,
      ...(description !== undefined ? { description } : {}),
      ...(customerReference !== undefined ? { customerReference } : {}),
    });
  }

  static rehydrate(props: PaymentProps): Payment {
    return new Payment(props);
  }

  /** Attaches the ledger posting and moves the payment to `SUCCEEDED`. */
  withLedgerTransaction(ledgerTransactionId: string, now: Date): Payment {
    if (this.props.status !== PaymentStatus.PENDING) {
      throw new ValidationError('Only a pending payment can be completed');
    }

    if (ledgerTransactionId.trim().length === 0) {
      throw new ValidationError('ledgerTransactionId is required');
    }

    return new Payment({
      ...this.props,
      status: PaymentStatus.SUCCEEDED,
      ledgerTransactionId,
      updatedAt: now,
    });
  }

  get paymentId(): string {
    return this.props.paymentId;
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get environment(): ApiKeyEnvironment {
    return this.props.environment;
  }

  get amount(): Money {
    return this.props.amount;
  }

  get fee(): Money {
    return this.props.fee;
  }

  get net(): Money {
    return this.props.net;
  }

  get currency(): string {
    return this.props.currency;
  }

  get status(): PaymentStatus {
    return this.props.status;
  }

  get idempotencyKey(): string {
    return this.props.idempotencyKey;
  }

  get requestHash(): string {
    return this.props.requestHash;
  }

  get ledgerTransactionId(): string | undefined {
    return this.props.ledgerTransactionId;
  }

  get description(): string | undefined {
    return this.props.description;
  }

  get customerReference(): string | undefined {
    return this.props.customerReference;
  }

  get metadata(): Readonly<Record<string, string>> {
    return this.props.metadata;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  toProps(): PaymentProps {
    return this.props;
  }
}

function optionalText(
  value: string | undefined,
  field: string,
  maxLength: number,
): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  const trimmed = value.trim();

  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new ValidationError(
      `${field} must be between 1 and ${maxLength} characters`,
    );
  }

  return trimmed;
}

function sanitizeMetadata(
  metadata: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> {
  if (metadata === undefined) {
    return {};
  }

  const entries = Object.entries(metadata);

  if (entries.length > MAX_METADATA_ENTRIES) {
    throw new ValidationError(
      `metadata supports at most ${MAX_METADATA_ENTRIES} keys`,
    );
  }

  const sanitized: Record<string, string> = {};

  for (const [key, value] of entries) {
    if (!METADATA_KEY_PATTERN.test(key)) {
      throw new ValidationError(`Invalid metadata key: ${key}`);
    }

    if (typeof value !== 'string' || value.length > MAX_METADATA_VALUE) {
      throw new ValidationError(
        `metadata.${key} must be a string of at most ${MAX_METADATA_VALUE} chars`,
      );
    }

    sanitized[key] = value;
  }

  return sanitized;
}
