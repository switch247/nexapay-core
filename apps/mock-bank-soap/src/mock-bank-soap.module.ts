import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';

import { CommonModule } from '@nexapay/common';

import { ChaosService } from './application/chaos.service';
import { BankSimulator } from './domain/bank-simulator';
import { SoapBankServer } from './infrastructure/soap/soap-bank.server';
import { MockBankExceptionFilter } from './presentation/filters/mock-bank-exception.filter';
import { MockBankController } from './presentation/http/mock-bank.controller';

/**
 * Standalone simulation of a legacy Ethiopian bank SOAP endpoint: XML
 * envelopes, configurable chaos (timeouts, latency, malformed XML, delayed
 * callbacks). Never part of the production payment path.
 */
@Module({
  imports: [CommonModule],
  controllers: [MockBankController],
  providers: [
    BankSimulator,
    ChaosService,
    SoapBankServer,
    {
      provide: APP_FILTER,
      useClass: MockBankExceptionFilter,
    },
  ],
  exports: [BankSimulator, ChaosService],
})
export class MockBankSoapModule {}
