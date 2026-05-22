import { SettlementStatus } from '@nexapay/contracts';

import { ValidationError } from '../errors/worker-error';

const MINOR_UNITS = /^[1-9]\d{0,18}$/;
const CURRENCY = /^[A-Z]{3}$/;

export interface SettlementProps {
  readonly settlementId: string;
  readonly paymentId: string;
  readonly merchantId: string;
  readonly amount: string;
  readonly currency: string;
  readonly status: SettlementStatus;
  readonly ledgerTransactionId?: string;
  readonly bankTransferId?: string;
  readonly bankReference?: string;
  readonly failureCode?: string;
  readonly failureReason?: string;
  readonly attempts: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateSettlementInput {
  readonly settlementId: string;
  readonly paymentId: string;
  readonly merchantId: string;
  readonly amount: string;
  readonly currency: string;
  readonly now: Date;
}

export interface CompleteSettlementInput {
  readonly ledgerTransactionId: string;
  readonly bankTransferId: string;
  readonly bankReference: string;
  readonly now: Date;
}

export interface FailSettlementInput {
  readonly failureCode: string;
  readonly failureReason: string;
  readonly retryable: boolean;
  readonly now: Date;
}

/**
 * One settlement per payment. The row is created on the first attempt and then
 * reused, so a redelivered event continues the same payout instead of creating
 * a second one. `attempts` counts processing runs, not bank calls.
 */
export class Settlement {
  private constructor(private readonly props: SettlementProps) {}

  static create(input: CreateSettlementInput): Settlement {
    if (input.settlementId.trim().length === 0) {
      throw new ValidationError('settlementId is required');
    }

    if (input.paymentId.trim().length === 0) {
      throw new ValidationError('paymentId is required');
    }

    if (input.merchantId.trim().length === 0) {
      throw new ValidationError('merchantId is required');
    }

    if (!MINOR_UNITS.test(input.amount)) {
      throw new ValidationError(
        'Settlement amount must be a positive integer string of minor units',
      );
    }

    if (!CURRENCY.test(input.currency)) {
      throw new ValidationError('Settlement currency must be a 3-letter code');
    }

    return new Settlement({
      settlementId: input.settlementId,
      paymentId: input.paymentId,
      merchantId: input.merchantId,
      amount: input.amount,
      currency: input.currency,
      status: SettlementStatus.PENDING,
      attempts: 0,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static rehydrate(props: SettlementProps): Settlement {
    return new Settlement(props);
  }

  /** Marks the start of a processing run. */
  beginAttempt(now: Date): Settlement {
    if (this.props.status === SettlementStatus.COMPLETED) {
      return this;
    }

    return new Settlement({
      ...this.props,
      status: SettlementStatus.PENDING,
      attempts: this.props.attempts + 1,
      updatedAt: now,
    });
  }

  complete(input: CompleteSettlementInput): Settlement {
    if (this.props.status === SettlementStatus.COMPLETED) {
      return this;
    }

    return new Settlement({
      ...this.props,
      status: SettlementStatus.COMPLETED,
      ledgerTransactionId: input.ledgerTransactionId,
      bankTransferId: input.bankTransferId,
      bankReference: input.bankReference,
      updatedAt: input.now,
    });
  }

  /**
   * A retryable failure returns to `PENDING`; a business rejection moves to
   * `DEAD_LETTER`. Either way the event claim is released so an operator can
   * replay it after fixing the cause.
   */
  fail(input: FailSettlementInput): Settlement {
    if (this.props.status === SettlementStatus.COMPLETED) {
      throw new ValidationError('A completed settlement cannot fail');
    }

    return new Settlement({
      ...this.props,
      status: input.retryable
        ? SettlementStatus.PENDING
        : SettlementStatus.DEAD_LETTER,
      failureCode: input.failureCode,
      failureReason: input.failureReason,
      updatedAt: input.now,
    });
  }

  get settlementId(): string {
    return this.props.settlementId;
  }

  get paymentId(): string {
    return this.props.paymentId;
  }

  get merchantId(): string {
    return this.props.merchantId;
  }

  get amount(): string {
    return this.props.amount;
  }

  get currency(): string {
    return this.props.currency;
  }

  get status(): SettlementStatus {
    return this.props.status;
  }

  get ledgerTransactionId(): string | undefined {
    return this.props.ledgerTransactionId;
  }

  get bankTransferId(): string | undefined {
    return this.props.bankTransferId;
  }

  get bankReference(): string | undefined {
    return this.props.bankReference;
  }

  get failureCode(): string | undefined {
    return this.props.failureCode;
  }

  get failureReason(): string | undefined {
    return this.props.failureReason;
  }

  get attempts(): number {
    return this.props.attempts;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  toProps(): SettlementProps {
    return this.props;
  }
}
