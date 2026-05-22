import { Controller, Get, Param, Query } from '@nestjs/common';

import type { Settlement } from '@nexapay/contracts';

import {
  GetSettlementUseCase,
  ListSettlementsUseCase,
} from '../../application/use-cases/settlement.use-cases';
import { ListMerchantQueryDto, SettlementParamDto } from './dto/settlement.dto';
import { settlementResponse } from './serializers';

/** Read model for merchant payouts. */
@Controller('worker/settlements')
export class SettlementsController {
  constructor(
    private readonly get: GetSettlementUseCase,
    private readonly list: ListSettlementsUseCase,
  ) {}

  @Get()
  async listForMerchant(
    @Query() query: ListMerchantQueryDto,
  ): Promise<readonly Settlement[]> {
    const settlements = await this.list.execute(query.merchantId, query.limit);

    return settlements.map(settlementResponse);
  }

  @Get(':merchantId/:paymentId')
  async read(@Param() params: SettlementParamDto): Promise<Settlement> {
    return settlementResponse(
      await this.get.execute(params.merchantId, params.paymentId),
    );
  }
}
