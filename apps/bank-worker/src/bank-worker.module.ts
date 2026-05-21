import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';

import { CommonModule } from '@nexapay/common';

import { ApplicationModule } from './application/application.module';
import { BankExceptionFilter } from './presentation/filters/bank-exception.filter';
import { PresentationModule } from './presentation/presentation.module';

/**
 * Legacy bank integration and asynchronous pipelines: SOAP adapter, Kafka
 * consumers (webhook dispatcher, notifications) and the reconciliation cron.
 */
@Module({
  imports: [CommonModule, ApplicationModule, PresentationModule],
  providers: [
    {
      provide: APP_FILTER,
      useClass: BankExceptionFilter,
    },
  ],
})
export class BankWorkerModule {}
