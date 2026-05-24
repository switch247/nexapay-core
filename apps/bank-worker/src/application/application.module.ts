import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';
import type { ILedgerTransport, IBankGateway } from '@nexapay/contracts';

import type { NotificationSender } from '../domain/ports/notifications';
import type {
  PayoutAccountRepository,
  ProcessedEventRepository,
  SettlementRepository,
} from '../domain/ports/settlement';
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
  WEBHOOK_SENDER,
  type Clock,
} from '../domain/ports/tokens';
import type {
  WebhookDeliveryRepository,
  WebhookEndpointRepository,
  WebhookSender,
} from '../domain/ports/webhooks';
import { BankInfrastructureModule } from '../infrastructure/bank/bank-infrastructure.module';
import { LedgerInfrastructureModule } from '../infrastructure/ledger/ledger-infrastructure.module';
import { MessagingInfrastructureModule } from '../infrastructure/messaging/messaging-infrastructure.module';
import { WorkerPersistenceModule } from '../infrastructure/persistence/mongo/worker-persistence.module';
import { WebhookInfrastructureModule } from '../infrastructure/webhooks/webhook-infrastructure.module';
import { PaymentEventConsumerService } from './services/payment-event-consumer.service';
import { ReconciliationScheduler } from './services/reconciliation/reconciliation-scheduler.service';
import { WebhookDispatcher } from './services/webhook-dispatcher.service';
import {
  GetBankAccountUseCase,
  GetBankTransferUseCase,
  SubmitBankTransferUseCase,
} from './use-cases/bank.use-cases';
import {
  GetPayoutAccountUseCase,
  GetSettlementUseCase,
  ListSettlementsUseCase,
  ProcessPaymentEventUseCase,
  RegisterPayoutAccountUseCase,
} from './use-cases/settlement.use-cases';
import { ReconcileSettlementsUseCase } from './use-cases/reconciliation/reconcile-settlements.use-case';
import {
  DeleteWebhookUseCase,
  ListWebhookDeliveriesUseCase,
  ListWebhooksUseCase,
  RegisterWebhookUseCase,
  ReplayWebhookDeliveryUseCase,
  RotateWebhookSecretUseCase,
} from './use-cases/webhooks.use-cases';

@Module({
  imports: [
    BankInfrastructureModule,
    WorkerPersistenceModule,
    LedgerInfrastructureModule,
    MessagingInfrastructureModule,
    WebhookInfrastructureModule,
  ],
  providers: [
    GetBankAccountUseCase,
    SubmitBankTransferUseCase,
    GetBankTransferUseCase,
    {
      provide: ProcessPaymentEventUseCase,
      inject: [
        PROCESSED_EVENT_REPOSITORY,
        SETTLEMENT_REPOSITORY,
        PAYOUT_ACCOUNT_REPOSITORY,
        WEBHOOK_ENDPOINT_REPOSITORY,
        WEBHOOK_DELIVERY_REPOSITORY,
        LEDGER_TRANSPORT,
        BANK_GATEWAY,
        NOTIFICATION_SENDER,
        CLOCK,
        ConfigService,
      ],
      useFactory: (
        processedEvents: ProcessedEventRepository,
        settlements: SettlementRepository,
        payoutAccounts: PayoutAccountRepository,
        webhookEndpoints: WebhookEndpointRepository,
        webhookDeliveries: WebhookDeliveryRepository,
        ledger: ILedgerTransport,
        bank: IBankGateway,
        notifications: NotificationSender,
        clock: Clock,
        config: ConfigService<Env, true>,
      ) =>
        new ProcessPaymentEventUseCase(
          processedEvents,
          settlements,
          payoutAccounts,
          webhookEndpoints,
          webhookDeliveries,
          ledger,
          bank,
          notifications,
          clock,
          {
            settlementBankAccount: config.get('SETTLEMENT_BANK_ACCOUNT', {
              infer: true,
            }),
            settlementLedgerAccount: config.get('SETTLEMENT_LEDGER_ACCOUNT', {
              infer: true,
            }),
          },
        ),
    },
    RegisterPayoutAccountUseCase,
    GetPayoutAccountUseCase,
    GetSettlementUseCase,
    ListSettlementsUseCase,
    {
      provide: RegisterWebhookUseCase,
      inject: [WEBHOOK_ENDPOINT_REPOSITORY, CLOCK, ConfigService],
      useFactory: (
        endpoints: WebhookEndpointRepository,
        clock: Clock,
        config: ConfigService<Env, true>,
      ) =>
        new RegisterWebhookUseCase(endpoints, clock, {
          masterSecret: config.get('WEBHOOK_SIGNING_SECRET', { infer: true }),
        }),
    },
    {
      provide: RotateWebhookSecretUseCase,
      inject: [WEBHOOK_ENDPOINT_REPOSITORY, CLOCK, ConfigService],
      useFactory: (
        endpoints: WebhookEndpointRepository,
        clock: Clock,
        config: ConfigService<Env, true>,
      ) =>
        new RotateWebhookSecretUseCase(endpoints, clock, {
          masterSecret: config.get('WEBHOOK_SIGNING_SECRET', { infer: true }),
        }),
    },
    ListWebhooksUseCase,
    DeleteWebhookUseCase,
    ListWebhookDeliveriesUseCase,
    ReplayWebhookDeliveryUseCase,
    {
      provide: WebhookDispatcher,
      inject: [
        WEBHOOK_DELIVERY_REPOSITORY,
        WEBHOOK_ENDPOINT_REPOSITORY,
        WEBHOOK_SENDER,
        CLOCK,
        ConfigService,
      ],
      useFactory: (
        deliveries: WebhookDeliveryRepository,
        endpoints: WebhookEndpointRepository,
        sender: WebhookSender,
        clock: Clock,
        config: ConfigService<Env, true>,
      ) =>
        new WebhookDispatcher(deliveries, endpoints, sender, clock, {
          enabled: config.get('WEBHOOK_DISPATCH_ENABLED', { infer: true }),
          intervalMs: config.get('WEBHOOK_DISPATCH_INTERVAL_MS', {
            infer: true,
          }),
          batchSize: config.get('WEBHOOK_DISPATCH_BATCH_SIZE', { infer: true }),
          maxAttempts: config.get('WEBHOOK_MAX_ATTEMPTS', { infer: true }),
          baseBackoffMs: config.get('WEBHOOK_BASE_BACKOFF_MS', { infer: true }),
          maxBackoffMs: config.get('WEBHOOK_MAX_BACKOFF_MS', { infer: true }),
          leaseMs: 30_000,
          masterSecret: config.get('WEBHOOK_SIGNING_SECRET', { infer: true }),
        }),
    },
    PaymentEventConsumerService,
    ReconcileSettlementsUseCase,
    ReconciliationScheduler,
  ],
  exports: [
    GetBankAccountUseCase,
    SubmitBankTransferUseCase,
    GetBankTransferUseCase,
    ProcessPaymentEventUseCase,
    RegisterPayoutAccountUseCase,
    GetPayoutAccountUseCase,
    GetSettlementUseCase,
    ListSettlementsUseCase,
    RegisterWebhookUseCase,
    RotateWebhookSecretUseCase,
    ListWebhooksUseCase,
    DeleteWebhookUseCase,
    ListWebhookDeliveriesUseCase,
    ReplayWebhookDeliveryUseCase,
    PaymentEventConsumerService,
    ReconcileSettlementsUseCase,
  ],
})
export class ApplicationModule {}
