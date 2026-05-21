import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';

import { BankAccountStatus, type BankAccount } from '@nexapay/contracts';

import {
  ChaosService,
  type ChaosSettings,
} from '../../application/chaos.service';
import { BankSimulator } from '../../domain/bank-simulator';
import { ConfigureChaosDto } from './dto/chaos.dto';

/**
 * Control surface for tests and demos. Runs on the Nest HTTP port (health),
 * never on the SOAP listener, so production-shaped clients cannot reach it.
 */
@Controller('mock-bank')
export class MockBankController {
  constructor(
    private readonly chaos: ChaosService,
    private readonly bank: BankSimulator,
  ) {}

  @Put('chaos')
  configureChaos(@Body() dto: ConfigureChaosDto): ChaosSettings {
    return this.chaos.configure(dto.mode, dto.latencyMs ?? 0);
  }

  @Get('chaos')
  readChaos(): ChaosSettings {
    return this.chaos.snapshot();
  }

  @Post('reset')
  @HttpCode(200)
  reset(): { readonly status: 'reset' } {
    this.bank.reset();
    this.chaos.reset();
    return { status: 'reset' };
  }

  @Get('accounts/:accountNumber')
  readAccount(@Param('accountNumber') accountNumber: string): BankAccount {
    const account = this.bank.getAccount(accountNumber);

    return {
      accountNumber: account.accountNumber,
      accountName: account.accountName,
      currency: account.currency,
      balance: account.balance.toString(),
      status:
        account.status === BankAccountStatus.BLOCKED
          ? BankAccountStatus.BLOCKED
          : BankAccountStatus.ACTIVE,
    };
  }
}
