import { Module } from '@nestjs/common';

import { MySqlModule } from '../infrastructure/mysql/mysql.module';
import { SystemClock } from '../infrastructure/time/system-clock';
import {
  CreateAccountUseCase,
  GetAccountUseCase,
  GetBalanceUseCase,
  GetTransactionUseCase,
  ListTransactionsUseCase,
  PostTransactionUseCase,
} from './use-cases/ledger.use-cases';
import { CLOCK } from '../domain/ports/tokens';

const USE_CASES = [
  CreateAccountUseCase,
  GetAccountUseCase,
  GetBalanceUseCase,
  PostTransactionUseCase,
  ListTransactionsUseCase,
  GetTransactionUseCase,
] as const;

/**
 * Ledger orchestration. Hosts no transport concerns: the same use cases back
 * REST today and gRPC in M7.
 */
@Module({
  imports: [MySqlModule],
  providers: [
    SystemClock,
    { provide: CLOCK, useExisting: SystemClock },
    ...USE_CASES,
  ],
  exports: [MySqlModule, CLOCK, ...USE_CASES],
})
export class ApplicationModule {}
