import { Module } from '@nestjs/common';

import { ApplicationModule } from '../application/application.module';
import { BankController } from './http/bank.controller';
import { PaymentEventsController } from './http/payment-events.controller';
import { PayoutAccountsController } from './http/payout-accounts.controller';
import { ReconciliationController } from './http/reconciliation/reconciliation.controller';
import { SettlementsController } from './http/settlements.controller';
import { WebhooksController } from './http/webhooks.controller';

@Module({
  imports: [ApplicationModule],
  controllers: [
    BankController,
    PayoutAccountsController,
    SettlementsController,
    PaymentEventsController,
    WebhooksController,
    ReconciliationController,
  ],
})
export class PresentationModule {}
