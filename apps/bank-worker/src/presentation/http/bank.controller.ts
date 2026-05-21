import { Body, Controller, Get, Param, Post } from '@nestjs/common';

import type { BankAccount, BankTransfer } from '@nexapay/contracts';

import {
  GetBankAccountUseCase,
  GetBankTransferUseCase,
  SubmitBankTransferUseCase,
} from '../../application/use-cases/bank.use-cases';
import {
  BankAccountParamDto,
  BankTransferParamDto,
  SubmitBankTransferDto,
} from './dto/bank.dto';

/**
 * Internal bank surface consumed by the gateway. It speaks the
 * provider-neutral contract; the SOAP XML stays inside the adapter.
 */
@Controller('bank')
export class BankController {
  constructor(
    private readonly getAccount: GetBankAccountUseCase,
    private readonly submitTransfer: SubmitBankTransferUseCase,
    private readonly getTransfer: GetBankTransferUseCase,
  ) {}

  @Get('accounts/:accountNumber')
  readAccount(@Param() params: BankAccountParamDto): Promise<BankAccount> {
    return this.getAccount.execute(params.accountNumber);
  }

  @Post('transfers')
  createTransfer(@Body() dto: SubmitBankTransferDto): Promise<BankTransfer> {
    return this.submitTransfer.execute({
      transferId: dto.transferId,
      debitAccount: dto.debitAccount,
      creditAccount: dto.creditAccount,
      amount: dto.amount,
      currency: dto.currency,
      reference: dto.reference,
    });
  }

  @Get('transfers/:transferId')
  readTransfer(@Param() params: BankTransferParamDto): Promise<BankTransfer> {
    return this.getTransfer.execute(params.transferId);
  }
}
