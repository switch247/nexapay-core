import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';

import {
  BankGatewayError,
  isRetryableBankError,
  isRetryableLedgerError,
  LedgerAccountType,
  LedgerTransportError,
  SettlementStatus,
  type IBankGateway,
  type ILedgerTransport,
  type PayoutAccount,
  type PaymentEventEnvelope,
} from '@nexapay/contracts';

import { Settlement } from '../../domain/entities/settlement.entity';
import { WebhookDelivery } from '../../domain/entities/webhook-delivery.entity';
import {
  NotFoundError,
  SettlementError,
  ValidationError,
} from '../../domain/errors/worker-error';
import type {
  NotificationSender,
  SettlementNotification,
} from '../../domain/ports/notifications';
import type {
  PayoutAccountRepository,
  ProcessedEventRepository,
  SettlementRepository,
} from '../../domain/ports/settlement';
import {
  BANK_GATEWAY,
  CLOCK,
  LEDGER_TRANSPORT,
  NOTIFICATION_SENDER,
  PAYOUT_ACCOUNT_REPOSITORY,
  PROCESSED_EVENT_REPOSITORY,
  SETTLEMENT_REPOSITORY,
  WEBHOOK_DELIVERY_REPOSITORY,
  WEBHOOK_ENDPOINT_REPOSITORY,
  type Clock,
} from '../../domain/ports/tokens';
import type {
  WebhookDeliveryRepository,
  WebhookEndpointRepository,
} from '../../domain/ports/webhooks';
import { buildWebhookPayload } from '../../domain/services/webhook-payload';

const PAYABLE_ACCOUNT = 'merchant:payable';
const MERCHANT_ID = /^[A-Za-z0-9][A-Za-z0-9:_-]{2,63}$/;
const ACCOUNT_NUMBER = /^\d{6,20}$/;
const CURRENCY = /^[A-Z]{3}$/;
const EVENT_LEASE_MS = 30_000;

export interface ProcessPaymentEventOptions {
  readonly settlementBankAccount: string;
  readonly settlementLedgerAccount: string;
}

export interface ProcessPaymentEventResult {
  readonly duplicate: boolean;
  readonly settlement: Settlement;
  readonly webhookDeliveries: number;
}

/**
 * Consumes `payment.succeeded` exactly once per event id and turns it into a
 * durable settlement plus merchant webhook deliveries.
 *
 * Ordering matters: the ledger posting happens before the bank transfer, so a
 * retry after a bank failure replays an idempotent journal entry instead of
 * paying twice. Both keys are derived from the event id, not from a clock.
 */
@Injectable()
export class ProcessPaymentEventUseCase {
  private readonly logger = new Logger(ProcessPaymentEventUseCase.name);

  constructor(
    @Inject(PROCESSED_EVENT_REPOSITORY)
    private readonly processedEvents: ProcessedEventRepository,
    @Inject(SETTLEMENT_REPOSITORY)
    private readonly settlements: SettlementRepository,
    @Inject(PAYOUT_ACCOUNT_REPOSITORY)
    private readonly payoutAccounts: PayoutAccountRepository,
    @Inject(WEBHOOK_ENDPOINT_REPOSITORY)
    private readonly webhookEndpoints: WebhookEndpointRepository,
    @Inject(WEBHOOK_DELIVERY_REPOSITORY)
    private readonly webhookDeliveries: WebhookDeliveryRepository,
    @Inject(LEDGER_TRANSPORT) private readonly ledger: ILedgerTransport,
    @Inject(BANK_GATEWAY) private readonly bank: IBankGateway,
    @Inject(NOTIFICATION_SENDER)
    private readonly notifications: NotificationSender,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly options: ProcessPaymentEventOptions,
  ) {}

  async execute(
    event: PaymentEventEnvelope,
  ): Promise<ProcessPaymentEventResult> {
    const now = this.clock.now();
    const claim = await this.processedEvents.claim(
      event.eventId,
      now,
      EVENT_LEASE_MS,
    );

    if (claim === 'completed') {
      const settlement = await this.requireSettlement(event);

      return { duplicate: true, settlement, webhookDeliveries: 0 };
    }

    if (claim === 'busy') {
      throw new SettlementError(
        'EVENT_IN_PROGRESS',
        `Event ${event.eventId} is already being processed`,
        true,
      );
    }

    const webhookDeliveries = await this.enqueueWebhooks(event, now);

    let settlement = await this.settlements.findByPaymentId(
      event.data.merchantId,
      event.data.paymentId,
    );

    if (settlement === null) {
      settlement = await this.settlements.createIfAbsent(
        Settlement.create({
          settlementId: randomUUID(),
          paymentId: event.data.paymentId,
          merchantId: event.data.merchantId,
          amount: event.data.net,
          currency: event.data.currency,
          now,
        }),
      );
    }

    if (settlement.status === SettlementStatus.COMPLETED) {
      await this.processedEvents.complete(event.eventId, this.clock.now());
      return { duplicate: false, settlement, webhookDeliveries };
    }

    settlement = settlement.beginAttempt(now);
    await this.settlements.save(settlement);

    try {
      const payout = await this.resolvePayoutAccount(event);
      const ledgerTransactionId = await this.postSettlement(event, settlement);
      const transfer = await this.bank.submitTransfer({
        transferId: bankTransferId(event.eventId),
        debitAccount: this.options.settlementBankAccount,
        creditAccount: payout.accountNumber,
        amount: event.data.net,
        currency: event.data.currency,
        reference: `Settlement ${settlement.settlementId}`,
      });

      settlement = settlement.complete({
        ledgerTransactionId,
        bankTransferId: transfer.transferId,
        bankReference: transfer.bankReference,
        now: this.clock.now(),
      });
      await this.settlements.save(settlement);

      await this.notifySafely({
        kind: 'settlement.completed',
        merchantId: event.data.merchantId,
        paymentId: event.data.paymentId,
        settlementId: settlement.settlementId,
        amount: event.data.net,
        currency: event.data.currency,
        bankReference: transfer.bankReference,
      });

      await this.processedEvents.complete(event.eventId, this.clock.now());

      return { duplicate: false, settlement, webhookDeliveries };
    } catch (error) {
      const failure = toSettlementError(error);

      settlement = settlement.fail({
        failureCode: failure.failureCode,
        failureReason: failure.message,
        retryable: failure.retryable,
        now: this.clock.now(),
      });
      await this.settlements.save(settlement);
      await this.notifySafely({
        kind: 'settlement.failed',
        merchantId: event.data.merchantId,
        paymentId: event.data.paymentId,
        settlementId: settlement.settlementId,
        amount: event.data.net,
        currency: event.data.currency,
        reason: failure.failureCode,
      });
      // Releasing the claim lets an operator replay the event after fixing
      // the cause; the settlement row keeps the failure for the audit trail.
      await this.processedEvents.release(event.eventId);

      throw failure;
    }
  }

  private async requireSettlement(
    event: PaymentEventEnvelope,
  ): Promise<Settlement> {
    const settlement = await this.settlements.findByPaymentId(
      event.data.merchantId,
      event.data.paymentId,
    );

    if (settlement === null) {
      throw new SettlementError(
        'SETTLEMENT_MISSING',
        `Event ${event.eventId} was marked processed without a settlement`,
        false,
      );
    }

    return settlement;
  }

  private async resolvePayoutAccount(
    event: PaymentEventEnvelope,
  ): Promise<PayoutAccount> {
    const payout = await this.payoutAccounts.findByMerchantId(
      event.data.merchantId,
    );

    if (payout === null) {
      throw new SettlementError(
        'NO_PAYOUT_ACCOUNT',
        `Merchant ${event.data.merchantId} has no payout account`,
        false,
      );
    }

    if (payout.currency !== event.data.currency) {
      throw new SettlementError(
        'PAYOUT_CURRENCY_MISMATCH',
        `Payout account is in ${payout.currency}, event is in ${event.data.currency}`,
        false,
      );
    }

    return payout;
  }

  private async postSettlement(
    event: PaymentEventEnvelope,
    settlement: Settlement,
  ): Promise<string> {
    const { merchantId, currency, net } = event.data;

    await Promise.all([
      this.ledger.ensureAccount({
        merchantId,
        accountId: PAYABLE_ACCOUNT,
        currency,
        type: LedgerAccountType.LIABILITY,
        name: 'Merchant payable',
      }),
      this.ledger.ensureAccount({
        merchantId,
        accountId: this.options.settlementLedgerAccount,
        currency,
        type: LedgerAccountType.ASSET,
        name: 'Platform bank',
        allowNegative: true,
      }),
    ]);

    const posted = await this.ledger.postTransaction({
      merchantId,
      idempotencyKey: settlementLedgerKey(event.eventId),
      reference: `Settlement ${settlement.settlementId}`,
      currency,
      entries: [
        {
          accountId: PAYABLE_ACCOUNT,
          direction: 'DEBIT',
          amount: net,
          currency,
        },
        {
          accountId: this.options.settlementLedgerAccount,
          direction: 'CREDIT',
          amount: net,
          currency,
        },
      ],
      metadata: {
        paymentId: event.data.paymentId,
        settlementId: settlement.settlementId,
        eventId: event.eventId,
      },
    });

    return posted.transactionId;
  }

  private async enqueueWebhooks(
    event: PaymentEventEnvelope,
    now: Date,
  ): Promise<number> {
    const endpoints = await this.webhookEndpoints.findActiveByMerchant(
      event.data.merchantId,
    );

    if (endpoints.length === 0) {
      return 0;
    }

    const payload = buildWebhookPayload(event);

    for (const endpoint of endpoints) {
      await this.webhookDeliveries.createIfAbsent(
        WebhookDelivery.create({
          deliveryId: randomUUID(),
          merchantId: event.data.merchantId,
          webhookId: endpoint.webhookId,
          eventId: event.eventId,
          eventType: event.type,
          url: endpoint.url,
          payload,
          now,
        }),
      );
    }

    return endpoints.length;
  }

  private async notifySafely(
    notification: SettlementNotification,
  ): Promise<void> {
    try {
      await this.notifications.send(notification);
    } catch (error) {
      // Notifications are best-effort; a provider outage must not turn a
      // completed payout into a retry that pays the merchant twice.
      this.logger.warn(
        `Notification ${notification.kind} failed for ${notification.paymentId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

export interface RegisterPayoutAccountCommand {
  readonly merchantId: string;
  readonly accountNumber: string;
  readonly accountName: string;
  readonly currency: string;
}

@Injectable()
export class RegisterPayoutAccountUseCase {
  constructor(
    @Inject(PAYOUT_ACCOUNT_REPOSITORY)
    private readonly payoutAccounts: PayoutAccountRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RegisterPayoutAccountCommand): Promise<PayoutAccount> {
    if (!MERCHANT_ID.test(command.merchantId)) {
      throw new ValidationError('Invalid merchantId');
    }

    if (!ACCOUNT_NUMBER.test(command.accountNumber)) {
      throw new ValidationError('accountNumber must be 6-20 digits');
    }

    const accountName = command.accountName.trim();

    if (accountName.length === 0 || accountName.length > 140) {
      throw new ValidationError(
        'accountName must be between 1 and 140 characters',
      );
    }

    if (!CURRENCY.test(command.currency)) {
      throw new ValidationError('currency must be a 3-letter ISO code');
    }

    return this.payoutAccounts.upsert({
      merchantId: command.merchantId,
      accountNumber: command.accountNumber,
      accountName,
      currency: command.currency,
      now: this.clock.now(),
    });
  }
}

@Injectable()
export class GetPayoutAccountUseCase {
  constructor(
    @Inject(PAYOUT_ACCOUNT_REPOSITORY)
    private readonly payoutAccounts: PayoutAccountRepository,
  ) {}

  async execute(merchantId: string): Promise<PayoutAccount> {
    const account = await this.payoutAccounts.findByMerchantId(merchantId);

    if (account === null) {
      throw new NotFoundError('Payout account not found');
    }

    return account;
  }
}

@Injectable()
export class GetSettlementUseCase {
  constructor(
    @Inject(SETTLEMENT_REPOSITORY)
    private readonly settlements: SettlementRepository,
  ) {}

  async execute(merchantId: string, paymentId: string): Promise<Settlement> {
    const settlement = await this.settlements.findByPaymentId(
      merchantId,
      paymentId,
    );

    if (settlement === null) {
      throw new NotFoundError('Settlement not found');
    }

    return settlement;
  }
}

@Injectable()
export class ListSettlementsUseCase {
  constructor(
    @Inject(SETTLEMENT_REPOSITORY)
    private readonly settlements: SettlementRepository,
  ) {}

  async execute(
    merchantId: string,
    limit?: number,
  ): Promise<readonly Settlement[]> {
    const bounded = Math.min(Math.max(limit ?? 50, 1), 200);
    return this.settlements.listByMerchant(merchantId, bounded);
  }
}

export function settlementLedgerKey(eventId: string): string {
  return `stl_${digest(eventId, 48)}`;
}

export function bankTransferId(eventId: string): string {
  return `stl-${digest(eventId, 32)}`;
}

function digest(value: string, length: number): string {
  return createHash('sha256')
    .update(value, 'utf8')
    .digest('hex')
    .slice(0, length);
}

function toSettlementError(error: unknown): SettlementError {
  if (error instanceof SettlementError) {
    return error;
  }

  if (error instanceof BankGatewayError) {
    return new SettlementError(
      error.code,
      error.message,
      isRetryableBankError(error.code),
    );
  }

  if (error instanceof LedgerTransportError) {
    return new SettlementError(
      error.code,
      error.message,
      isRetryableLedgerError(error.code),
    );
  }

  return new SettlementError(
    'INTERNAL',
    error instanceof Error ? error.message : 'Settlement failed',
    true,
  );
}
