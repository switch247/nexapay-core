import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';

import {
  type ApiKeyEnvironment,
  type ILedgerTransport,
  isRetryableLedgerError,
  type LedgerEntryInput,
  LedgerAccountType,
  LedgerTransportError,
} from '@nexapay/contracts';

import { Payment } from '../../../domain/entities/payment.entity';
import {
  ConflictError,
  LedgerUnavailableError,
  NotFoundError,
  PaymentFailedError,
} from '../../../domain/errors/domain-error';
import type {
  OutboxEvent,
  OutboxRepository,
  PaymentEventPublisher,
  PaymentRepository,
} from '../../../domain/ports/payments';
import type { PageRequest, PageResult } from '../../../domain/ports/pagination';
import {
  CLOCK,
  FEE_POLICY,
  LEDGER_TRANSPORT,
  OUTBOX_REPOSITORY,
  PAYMENT_EVENT_PUBLISHER,
  PAYMENT_REPOSITORY,
  type Clock,
} from '../../../domain/ports/tokens';
import { type FeePolicy } from '../../../domain/value-objects/fee-policy';
import { Money } from '../../../domain/value-objects/money';
import { hashPaymentRequest } from '../../services/payment-request-hash';

const CLEARING_ACCOUNT = 'platform:clearing';
const PAYABLE_ACCOUNT = 'merchant:payable';
const FEES_ACCOUNT = 'platform:fees';

export interface CreatePaymentCommand {
  readonly merchantId: string;
  readonly environment: ApiKeyEnvironment;
  readonly idempotencyKey: string;
  readonly amount: string;
  readonly currency: string;
  readonly description?: string;
  readonly customerReference?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface CreatePaymentResult {
  readonly payment: Payment;
  readonly replayed: boolean;
}

@Injectable()
export class CreatePaymentUseCase {
  private readonly logger = new Logger(CreatePaymentUseCase.name);

  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(OUTBOX_REPOSITORY) private readonly outbox: OutboxRepository,
    @Inject(PAYMENT_EVENT_PUBLISHER)
    private readonly publisher: PaymentEventPublisher,
    @Inject(LEDGER_TRANSPORT) private readonly ledger: ILedgerTransport,
    @Inject(FEE_POLICY) private readonly feePolicy: FeePolicy,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CreatePaymentCommand): Promise<CreatePaymentResult> {
    const requestHash = hashPaymentRequest(command);
    const existing = await this.payments.findByIdempotencyKey(
      command.merchantId,
      command.environment,
      command.idempotencyKey,
    );

    if (existing !== null) {
      return this.replay(existing, requestHash);
    }

    // Validate and price before touching the ledger: a rejected request must
    // never leave a journal entry behind.
    const amount = Money.positive(command.amount, command.currency);
    const fee = this.feePolicy.calculate(amount);
    const now = this.clock.now();
    const draft = Payment.createDraft({
      paymentId: randomUUID(),
      merchantId: command.merchantId,
      environment: command.environment,
      amount,
      fee,
      idempotencyKey: command.idempotencyKey,
      requestHash,
      ...(command.description !== undefined
        ? { description: command.description }
        : {}),
      ...(command.customerReference !== undefined
        ? { customerReference: command.customerReference }
        : {}),
      ...(command.metadata !== undefined ? { metadata: command.metadata } : {}),
      now,
    });

    await this.ensureLedgerAccounts(command.merchantId, command.currency);

    let ledgerTransactionId: string;

    try {
      const posted = await this.ledger.postTransaction({
        merchantId: command.merchantId,
        // Deterministic: a retry after a crash before persistence replays the
        // same journal entry instead of charging the merchant twice.
        idempotencyKey: ledgerIdempotencyKey(
          command.merchantId,
          command.environment,
          command.idempotencyKey,
        ),
        reference: `Payment ${draft.paymentId}`,
        currency: command.currency,
        entries: entriesFor(draft),
        metadata: {
          paymentId: draft.paymentId,
          merchantId: draft.merchantId,
          idempotencyKey: draft.idempotencyKey,
        },
      });

      ledgerTransactionId = posted.transactionId;
    } catch (error) {
      throw toPaymentError(error);
    }

    const payment = draft.withLedgerTransaction(
      ledgerTransactionId,
      this.clock.now(),
    );
    const created = await this.payments.create(payment);

    if (!created) {
      // A concurrent request with the same key won the unique index; the
      // ledger replay above already pointed both callers at one posting.
      const winner = await this.payments.findByIdempotencyKey(
        command.merchantId,
        command.environment,
        command.idempotencyKey,
      );

      if (winner === null) {
        throw new ConflictError('Payment could not be persisted');
      }

      return this.replay(winner, requestHash);
    }

    await this.emitSafely(payment);

    return { payment, replayed: false };
  }

  private replay(existing: Payment, requestHash: string): CreatePaymentResult {
    if (existing.requestHash !== requestHash) {
      throw new ConflictError(
        'Idempotency-Key was already used with a different payload',
      );
    }

    return { payment: existing, replayed: true };
  }

  private async ensureLedgerAccounts(
    merchantId: string,
    currency: string,
  ): Promise<void> {
    try {
      await Promise.all([
        this.ledger.ensureAccount({
          merchantId,
          accountId: CLEARING_ACCOUNT,
          currency,
          type: LedgerAccountType.ASSET,
          name: 'Card clearing',
          allowNegative: true,
        }),
        this.ledger.ensureAccount({
          merchantId,
          accountId: PAYABLE_ACCOUNT,
          currency,
          type: LedgerAccountType.LIABILITY,
          name: 'Merchant payable',
        }),
        this.ledger.ensureAccount({
          merchantId,
          accountId: FEES_ACCOUNT,
          currency,
          type: LedgerAccountType.REVENUE,
          name: 'Fee revenue',
        }),
      ]);
    } catch (error) {
      throw toPaymentError(error);
    }
  }

  private async emitSafely(payment: Payment): Promise<void> {
    const event: OutboxEvent = {
      eventId: randomUUID(),
      type: 'payment.succeeded',
      aggregateId: payment.paymentId,
      merchantId: payment.merchantId,
      payload: {
        paymentId: payment.paymentId,
        merchantId: payment.merchantId,
        environment: payment.environment,
        amount: payment.amount.toMinorUnits(),
        currency: payment.currency,
        fee: payment.fee.toMinorUnits(),
        net: payment.net.toMinorUnits(),
        ledgerTransactionId: payment.ledgerTransactionId ?? '',
        createdAt: payment.createdAt.toISOString(),
      },
      createdAt: this.clock.now(),
    };

    try {
      await this.outbox.append(event);
    } catch (error) {
      // The payment is already committed; losing the event must not turn a
      // successful charge into a 500. The relay (M12) reconciles from the
      // ledger if an outbox row is ever missing.
      this.logger.error(
        `Failed to append outbox event for payment ${payment.paymentId}`,
        error instanceof Error ? error.stack : String(error),
      );
      return;
    }

    try {
      await this.publisher.publish(event);
      await this.outbox.markPublished(event.eventId, this.clock.now());
    } catch (error) {
      // At-least-once delivery: the event stays pending for the relay.
      this.logger.warn(
        `Payment event ${event.eventId} is pending: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

@Injectable()
export class GetPaymentUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
  ) {}

  async execute(
    merchantId: string,
    paymentId: string,
    environment: ApiKeyEnvironment,
  ): Promise<Payment> {
    const payment = await this.payments.findById(
      merchantId,
      paymentId,
      environment,
    );

    if (payment === null) {
      throw new NotFoundError('Payment not found');
    }

    return payment;
  }
}

@Injectable()
export class ListPaymentsUseCase {
  constructor(
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
  ) {}

  async execute(
    merchantId: string,
    environment: ApiKeyEnvironment,
    page: PageRequest,
  ): Promise<PageResult<Payment>> {
    return this.payments.listByMerchant(merchantId, environment, page);
  }
}

function ledgerIdempotencyKey(
  merchantId: string,
  environment: ApiKeyEnvironment,
  idempotencyKey: string,
): string {
  const digest = createHash('sha256')
    .update(`${merchantId}:${environment}:${idempotencyKey}`, 'utf8')
    .digest('hex')
    .slice(0, 48);

  return `pay_${digest}`;
}

function entriesFor(payment: Payment): readonly LedgerEntryInput[] {
  const entries: LedgerEntryInput[] = [
    {
      accountId: CLEARING_ACCOUNT,
      direction: 'DEBIT',
      amount: payment.amount.toMinorUnits(),
      currency: payment.currency,
    },
    {
      accountId: PAYABLE_ACCOUNT,
      direction: 'CREDIT',
      amount: payment.net.toMinorUnits(),
      currency: payment.currency,
    },
  ];

  if (payment.fee.isPositive()) {
    entries.push({
      accountId: FEES_ACCOUNT,
      direction: 'CREDIT',
      amount: payment.fee.toMinorUnits(),
      currency: payment.currency,
    });
  }

  return entries;
}

function toPaymentError(error: unknown): Error {
  if (error instanceof LedgerTransportError) {
    return isRetryableLedgerError(error.code)
      ? new LedgerUnavailableError(error.message)
      : new PaymentFailedError(error.message);
  }

  return error instanceof Error
    ? error
    : new PaymentFailedError('Payment could not be processed');
}
