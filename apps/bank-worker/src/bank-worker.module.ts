import { Module } from '@nestjs/common';
import { CommonModule } from '@nexapay/common';

/**
 * Legacy bank integration and asynchronous pipelines: SOAP adapter, Kafka
 * consumers (webhook dispatcher, notifications) and the reconciliation cron.
 */
@Module({
  imports: [CommonModule],
})
export class BankWorkerModule {}
