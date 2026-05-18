import { Inject, Injectable } from '@nestjs/common';

import type { Merchant } from '../../../domain/entities/merchant.entity';
import type { MerchantRepository } from '../../../domain/ports/repositories';
import { MERCHANT_REPOSITORY } from '../../../domain/ports/tokens';

@Injectable()
export class ListMerchantsUseCase {
  constructor(
    @Inject(MERCHANT_REPOSITORY)
    private readonly merchants: MerchantRepository,
  ) {}

  async execute(limit: number): Promise<Merchant[]> {
    return this.merchants.listAll(limit);
  }
}
