import { Body, Controller, Get, Param, Put } from '@nestjs/common';

import type { PayoutAccount } from '@nexapay/contracts';

import {
  GetPayoutAccountUseCase,
  RegisterPayoutAccountUseCase,
} from '../../application/use-cases/settlement.use-cases';
import {
  MerchantParamDto,
  RegisterPayoutAccountDto,
} from './dto/settlement.dto';

/** Internal payout-account registry used by the gateway's onboarding flow. */
@Controller('worker/payout-accounts')
export class PayoutAccountsController {
  constructor(
    private readonly register: RegisterPayoutAccountUseCase,
    private readonly get: GetPayoutAccountUseCase,
  ) {}

  @Put(':merchantId')
  upsert(
    @Param() params: MerchantParamDto,
    @Body() dto: RegisterPayoutAccountDto,
  ): Promise<PayoutAccount> {
    return this.register.execute({
      merchantId: params.merchantId,
      accountNumber: dto.accountNumber,
      accountName: dto.accountName,
      currency: dto.currency,
    });
  }

  @Get(':merchantId')
  read(@Param() params: MerchantParamDto): Promise<PayoutAccount> {
    return this.get.execute(params.merchantId);
  }
}
