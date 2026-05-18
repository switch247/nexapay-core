import { Inject, Injectable } from '@nestjs/common';

import type { Merchant } from '../../../domain/entities/merchant.entity';
import { NotFoundError } from '../../../domain/errors/domain-error';
import type { MerchantRepository } from '../../../domain/ports/repositories';
import { MERCHANT_REPOSITORY } from '../../../domain/ports/tokens';

@Injectable()
export class GetMerchantUseCase {
  constructor(
    @Inject(MERCHANT_REPOSITORY)
    private readonly merchants: MerchantRepository,
  ) {}

  async execute(merchantId: string): Promise<Merchant> {
    const merchant = await this.merchants.findById(merchantId);

    if (merchant === null) {
      throw new NotFoundError('Merchant not found');
    }

    return merchant;
  }
}
