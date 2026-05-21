import { Module } from '@nestjs/common';

import { BankInfrastructureModule } from '../infrastructure/bank/bank-infrastructure.module';
import {
  GetBankAccountUseCase,
  GetBankTransferUseCase,
  SubmitBankTransferUseCase,
} from './use-cases/bank.use-cases';

@Module({
  imports: [BankInfrastructureModule],
  providers: [
    GetBankAccountUseCase,
    SubmitBankTransferUseCase,
    GetBankTransferUseCase,
  ],
  exports: [
    GetBankAccountUseCase,
    SubmitBankTransferUseCase,
    GetBankTransferUseCase,
  ],
})
export class ApplicationModule {}
