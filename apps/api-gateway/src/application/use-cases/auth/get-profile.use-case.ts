import { Inject, Injectable } from '@nestjs/common';

import type { Merchant } from '../../../domain/entities/merchant.entity';
import type { User } from '../../../domain/entities/user.entity';
import { UnauthorizedError } from '../../../domain/errors/domain-error';
import type {
  MerchantRepository,
  UserRepository,
} from '../../../domain/ports/repositories';
import {
  MERCHANT_REPOSITORY,
  USER_REPOSITORY,
} from '../../../domain/ports/tokens';

export interface ProfileResult {
  readonly user: User;
  readonly merchant: Merchant | null;
}

@Injectable()
export class GetProfileUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(MERCHANT_REPOSITORY)
    private readonly merchants: MerchantRepository,
  ) {}

  async execute(userId: string): Promise<ProfileResult> {
    const user = await this.users.findById(userId);

    if (user === null || !user.isActive()) {
      throw new UnauthorizedError();
    }

    const merchant = await this.merchants.findById(user.merchantId);

    return { user, merchant };
  }
}
