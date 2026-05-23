import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';

import type {
  OutboxRepository,
  PaymentEventPublisher,
} from '../domain/ports/payments';
import {
  CLOCK,
  FEE_POLICY,
  OUTBOX_REPOSITORY,
  PAYMENT_EVENT_PUBLISHER,
  SANDBOX_SIMULATOR,
  WORKER_WEBHOOK_CLIENT,
  type Clock,
} from '../domain/ports/tokens';
import { FeePolicy } from '../domain/value-objects/fee-policy';
import { LedgerClientModule } from '../infrastructure/ledger/ledger-client.module';
import { MessagingModule } from '../infrastructure/messaging/messaging.module';
import { MockBankSimulatorClient } from '../infrastructure/sandbox/mock-bank-simulator.client';
import { PersistenceModule } from '../infrastructure/persistence/mongo/persistence.module';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { SecurityModule } from '../infrastructure/security/security.module';
import { OutboxRelay } from './services/outbox-relay.service';
import { SessionIssuer } from './services/session-issuer.service';
import { ListMerchantsUseCase } from './use-cases/admin/list-merchants.use-case';
import {
  CreateApiKeyUseCase,
  ListApiKeysUseCase,
  RevokeApiKeyUseCase,
  RotateApiKeyUseCase,
} from './use-cases/api-keys/api-key.use-cases';
import { CompleteMfaLoginUseCase } from './use-cases/auth/complete-mfa-login.use-case';
import { GetProfileUseCase } from './use-cases/auth/get-profile.use-case';
import { LoginUseCase } from './use-cases/auth/login.use-case';
import { LogoutUseCase } from './use-cases/auth/logout.use-case';
import { RefreshSessionUseCase } from './use-cases/auth/refresh-session.use-case';
import { RegisterMerchantUseCase } from './use-cases/auth/register-merchant.use-case';
import { GetMerchantUseCase } from './use-cases/merchant/get-merchant.use-case';
import {
  CreatePaymentUseCase,
  GetPaymentUseCase,
  ListPaymentsUseCase,
} from './use-cases/payments/payment.use-cases';
import {
  DeletePortalWebhookUseCase,
  ListPortalWebhookDeliveriesUseCase,
  ListPortalWebhooksUseCase,
  RegisterPortalWebhookUseCase,
  ReplayPortalWebhookDeliveryUseCase,
  RotatePortalWebhookSecretUseCase,
} from './use-cases/portal/webhook.use-cases';
import { ResetSandboxUseCase } from './use-cases/portal/reset-sandbox.use-case';
import {
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  StartTwoFactorUseCase,
} from './use-cases/two-factor/two-factor.use-cases';
import { WorkerWebhookHttpClient } from '../infrastructure/webhooks/worker-webhook.http-client';

const USE_CASES = [
  RegisterMerchantUseCase,
  LoginUseCase,
  CompleteMfaLoginUseCase,
  RefreshSessionUseCase,
  LogoutUseCase,
  GetProfileUseCase,
  StartTwoFactorUseCase,
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  CreateApiKeyUseCase,
  ListApiKeysUseCase,
  RotateApiKeyUseCase,
  RevokeApiKeyUseCase,
  ListMerchantsUseCase,
  GetMerchantUseCase,
  CreatePaymentUseCase,
  GetPaymentUseCase,
  ListPaymentsUseCase,
  ListPortalWebhooksUseCase,
  RegisterPortalWebhookUseCase,
  DeletePortalWebhookUseCase,
  RotatePortalWebhookSecretUseCase,
  ListPortalWebhookDeliveriesUseCase,
  ReplayPortalWebhookDeliveryUseCase,
  ResetSandboxUseCase,
] as const;

/**
 * Orchestration layer. It owns no framework-specific request objects, only the
 * ports exposed by the domain.
 */
@Module({
  imports: [
    PersistenceModule,
    RedisModule,
    SecurityModule,
    LedgerClientModule,
    MessagingModule,
  ],
  providers: [
    SessionIssuer,
    {
      provide: OutboxRelay,
      inject: [
        OUTBOX_REPOSITORY,
        PAYMENT_EVENT_PUBLISHER,
        CLOCK,
        ConfigService,
      ],
      useFactory: (
        outbox: OutboxRepository,
        publisher: PaymentEventPublisher,
        clock: Clock,
        config: ConfigService<Env, true>,
      ) =>
        new OutboxRelay(outbox, publisher, clock, {
          enabled: config.get('OUTBOX_RELAY_ENABLED', { infer: true }),
          intervalMs: config.get('OUTBOX_RELAY_INTERVAL_MS', { infer: true }),
          batchSize: config.get('OUTBOX_RELAY_BATCH_SIZE', { infer: true }),
        }),
    },
    {
      provide: FEE_POLICY,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new FeePolicy(
          config.get('PAYMENT_FEE_BPS', { infer: true }),
          BigInt(config.get('PAYMENT_FEE_FIXED_MINOR', { infer: true })),
        ),
    },
    {
      provide: WORKER_WEBHOOK_CLIENT,
      useExisting: WorkerWebhookHttpClient,
    },
    WorkerWebhookHttpClient,
    {
      provide: SANDBOX_SIMULATOR,
      useExisting: MockBankSimulatorClient,
    },
    MockBankSimulatorClient,
    ...USE_CASES,
  ],
  exports: [
    PersistenceModule,
    RedisModule,
    SecurityModule,
    LedgerClientModule,
    MessagingModule,
    FEE_POLICY,
    SessionIssuer,
    OutboxRelay,
    WORKER_WEBHOOK_CLIENT,
    SANDBOX_SIMULATOR,
    ...USE_CASES,
  ],
})
export class ApplicationModule {}
