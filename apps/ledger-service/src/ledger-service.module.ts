import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';

import { CommonModule } from '@nexapay/common';

import { ApplicationModule } from './application/application.module';
import { LedgerExceptionFilter } from './presentation/filters/ledger-exception.filter';
import { PresentationModule } from './presentation/presentation.module';

/**
 * Double-entry financial core. Owns MySQL exclusively. The REST surface is the
 * internal transport used by the gateway; gRPC is added in M7 behind the same
 * `ILedgerTransport` contract.
 */
@Module({
  imports: [CommonModule, ApplicationModule, PresentationModule],
  providers: [{ provide: APP_FILTER, useClass: LedgerExceptionFilter }],
})
export class LedgerServiceModule {}
