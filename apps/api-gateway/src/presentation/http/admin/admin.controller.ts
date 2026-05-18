import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@nexapay/contracts';

import { ListMerchantsUseCase } from '../../../application/use-cases/admin/list-merchants.use-case';
import { Roles } from '../../decorators/auth.decorators';
import {
  toMerchantSummary,
  type MerchantSummaryResponse,
} from '../../http/response-mappers';
import { ListMerchantsQueryDto } from '../auth/dto/auth.dto';

@Controller('admin')
@Roles(Role.ADMIN)
export class AdminController {
  constructor(private readonly listMerchants: ListMerchantsUseCase) {}

  @Get('merchants')
  async list(
    @Query() query: ListMerchantsQueryDto,
  ): Promise<{ data: MerchantSummaryResponse[] }> {
    const merchants = await this.listMerchants.execute(query.limit ?? 50);
    return { data: merchants.map(toMerchantSummary) };
  }
}
