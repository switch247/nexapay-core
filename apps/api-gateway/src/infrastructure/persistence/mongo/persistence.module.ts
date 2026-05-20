import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import {
  API_KEY_REPOSITORY,
  MERCHANT_REPOSITORY,
  OUTBOX_REPOSITORY,
  PAYMENT_REPOSITORY,
  SESSION_REPOSITORY,
  USER_REPOSITORY,
} from '../../../domain/ports/tokens';
import { SecurityModule } from '../../security/security.module';
import { MongoModule } from './mongo.module';
import { MongoApiKeyRepository } from './repositories/mongo-api-key.repository';
import { MongoMerchantRepository } from './repositories/mongo-merchant.repository';
import { MongoOutboxRepository } from './repositories/mongo-outbox.repository';
import { MongoPaymentRepository } from './repositories/mongo-payment.repository';
import { MongoSessionRepository } from './repositories/mongo-session.repository';
import { MongoUserRepository } from './repositories/mongo-user.repository';
import { ApiKeyRecord, ApiKeySchema } from './schemas/api-key.schema';
import { MerchantRecord, MerchantSchema } from './schemas/merchant.schema';
import {
  OutboxEventRecord,
  OutboxEventSchema,
} from './schemas/outbox-event.schema';
import { PaymentRecord, PaymentSchema } from './schemas/payment.schema';
import { SessionRecord, SessionSchema } from './schemas/session.schema';
import { UserRecord, UserSchema } from './schemas/user.schema';

@Module({
  imports: [
    MongoModule,
    SecurityModule,
    MongooseModule.forFeature([
      { name: MerchantRecord.name, schema: MerchantSchema },
      { name: UserRecord.name, schema: UserSchema },
      { name: SessionRecord.name, schema: SessionSchema },
      { name: ApiKeyRecord.name, schema: ApiKeySchema },
      { name: PaymentRecord.name, schema: PaymentSchema },
      { name: OutboxEventRecord.name, schema: OutboxEventSchema },
    ]),
  ],
  providers: [
    MongoMerchantRepository,
    MongoUserRepository,
    MongoSessionRepository,
    MongoApiKeyRepository,
    MongoPaymentRepository,
    MongoOutboxRepository,
    { provide: MERCHANT_REPOSITORY, useExisting: MongoMerchantRepository },
    { provide: USER_REPOSITORY, useExisting: MongoUserRepository },
    { provide: SESSION_REPOSITORY, useExisting: MongoSessionRepository },
    { provide: API_KEY_REPOSITORY, useExisting: MongoApiKeyRepository },
    { provide: PAYMENT_REPOSITORY, useExisting: MongoPaymentRepository },
    { provide: OUTBOX_REPOSITORY, useExisting: MongoOutboxRepository },
  ],
  exports: [
    MongooseModule,
    MERCHANT_REPOSITORY,
    USER_REPOSITORY,
    SESSION_REPOSITORY,
    API_KEY_REPOSITORY,
    PAYMENT_REPOSITORY,
    OUTBOX_REPOSITORY,
  ],
})
export class PersistenceModule {}
