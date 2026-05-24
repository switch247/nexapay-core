import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import {
  PAYOUT_ACCOUNT_REPOSITORY,
  PROCESSED_EVENT_REPOSITORY,
  RECONCILIATION_REPOSITORY,
  SETTLEMENT_REPOSITORY,
  WEBHOOK_DELIVERY_REPOSITORY,
  WEBHOOK_ENDPOINT_REPOSITORY,
} from '../../../domain/ports/tokens';
import { MongoModule } from './mongo.module';
import { MongoPayoutAccountRepository } from './repositories/mongo-payout-account.repository';
import { MongoProcessedEventRepository } from './repositories/mongo-processed-event.repository';
import { MongoReconciliationRepository } from './repositories/reconciliation/mongo-reconciliation.repository';
import { MongoSettlementRepository } from './repositories/mongo-settlement.repository';
import { MongoWebhookDeliveryRepository } from './repositories/mongo-webhook-delivery.repository';
import { MongoWebhookEndpointRepository } from './repositories/mongo-webhook-endpoint.repository';
import {
  PayoutAccountRecord,
  PayoutAccountSchema,
} from './schemas/payout-account.schema';
import {
  ProcessedEventRecord,
  ProcessedEventSchema,
} from './schemas/processed-event.schema';
import {
  ReconciliationRunRecord,
  ReconciliationRunSchema,
} from './schemas/reconciliation-run.schema';
import {
  SettlementRecord,
  SettlementSchema,
} from './schemas/settlement.schema';
import {
  WebhookDeliveryRecord,
  WebhookDeliverySchema,
} from './schemas/webhook-delivery.schema';
import {
  WebhookEndpointRecord,
  WebhookEndpointSchema,
} from './schemas/webhook-endpoint.schema';

@Module({
  imports: [
    MongoModule,
    MongooseModule.forFeature([
      { name: SettlementRecord.name, schema: SettlementSchema },
      { name: PayoutAccountRecord.name, schema: PayoutAccountSchema },
      { name: ProcessedEventRecord.name, schema: ProcessedEventSchema },
      { name: WebhookEndpointRecord.name, schema: WebhookEndpointSchema },
      { name: WebhookDeliveryRecord.name, schema: WebhookDeliverySchema },
      { name: ReconciliationRunRecord.name, schema: ReconciliationRunSchema },
    ]),
  ],
  providers: [
    MongoSettlementRepository,
    MongoPayoutAccountRepository,
    MongoProcessedEventRepository,
    MongoReconciliationRepository,
    MongoWebhookEndpointRepository,
    MongoWebhookDeliveryRepository,
    { provide: SETTLEMENT_REPOSITORY, useExisting: MongoSettlementRepository },
    {
      provide: PAYOUT_ACCOUNT_REPOSITORY,
      useExisting: MongoPayoutAccountRepository,
    },
    {
      provide: PROCESSED_EVENT_REPOSITORY,
      useExisting: MongoProcessedEventRepository,
    },
    {
      provide: WEBHOOK_ENDPOINT_REPOSITORY,
      useExisting: MongoWebhookEndpointRepository,
    },
    {
      provide: WEBHOOK_DELIVERY_REPOSITORY,
      useExisting: MongoWebhookDeliveryRepository,
    },
    {
      provide: RECONCILIATION_REPOSITORY,
      useExisting: MongoReconciliationRepository,
    },
  ],
  exports: [
    MongooseModule,
    SETTLEMENT_REPOSITORY,
    PAYOUT_ACCOUNT_REPOSITORY,
    PROCESSED_EVENT_REPOSITORY,
    WEBHOOK_ENDPOINT_REPOSITORY,
    WEBHOOK_DELIVERY_REPOSITORY,
    RECONCILIATION_REPOSITORY,
  ],
})
export class WorkerPersistenceModule {}
