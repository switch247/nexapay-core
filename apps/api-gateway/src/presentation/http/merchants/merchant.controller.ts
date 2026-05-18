import { Controller, Get, Param } from '@nestjs/common';
import { Role } from '@nexapay/contracts';

import { GetMerchantUseCase } from '../../../application/use-cases/merchant/get-merchant.use-case';
import { Roles } from '../../decorators/auth.decorators';
import {
  toMerchantSummary,
  type MerchantSummaryResponse,
} from '../../http/response-mappers';

@Controller('merchants')
export class MerchantController {
  constructor(private readonly getMerchant: GetMerchantUseCase) {}

  @Roles(Role.MERCHANT_OWNER, Role.DEVELOPER, Role.ADMIN)
  @Get(':merchantId')
  async get(
    @Param('merchantId') merchantId: string,
  ): Promise<MerchantSummaryResponse> {
    const merchant = await this.getMerchant.execute(merchantId);
    return toMerchantSummary(merchant);
  }
}
