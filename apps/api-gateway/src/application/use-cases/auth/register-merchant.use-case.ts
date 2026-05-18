import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { AccountStatus, Role } from '@nexapay/contracts';

import { Merchant } from '../../../domain/entities/merchant.entity';
import { User } from '../../../domain/entities/user.entity';
import { ConflictError } from '../../../domain/errors/domain-error';
import type { PasswordHasher } from '../../../domain/ports/security';
import type {
  MerchantRepository,
  UserRepository,
} from '../../../domain/ports/repositories';
import {
  CLOCK,
  MERCHANT_REPOSITORY,
  PASSWORD_HASHER,
  USER_REPOSITORY,
  type Clock,
} from '../../../domain/ports/tokens';
import { Email } from '../../../domain/value-objects/email.vo';
import { PlainPassword } from '../../../domain/value-objects/password.vo';

export interface RegisterMerchantCommand {
  readonly businessName: string;
  readonly email: string;
  readonly password: string;
}

export interface RegisteredMerchant {
  readonly merchantId: string;
  readonly userId: string;
  readonly email: string;
}

@Injectable()
export class RegisterMerchantUseCase {
  constructor(
    @Inject(MERCHANT_REPOSITORY)
    private readonly merchants: MerchantRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RegisterMerchantCommand): Promise<RegisteredMerchant> {
    const email = Email.create(command.email);
    const password = PlainPassword.create(command.password);

    const existingUser = await this.users.findByEmail(email.value);
    if (existingUser !== null) {
      throw new ConflictError('Email is already registered');
    }

    const now = this.clock.now();
    const merchant = Merchant.create({
      merchantId: randomUUID(),
      businessName: command.businessName,
      email,
      now,
    });

    const user = User.rehydrate({
      userId: randomUUID(),
      merchantId: merchant.merchantId,
      email: email.value,
      passwordHash: await this.hasher.hash(password.value),
      role: Role.MERCHANT_OWNER,
      status: AccountStatus.ACTIVE,
      twoFactor: { enabled: false },
      createdAt: now,
      updatedAt: now,
    });

    // MongoDB standalone has no multi-collection transaction here; the unique
    // email index is the real guard, and the merchant row is compensated if the
    // user insert loses the race.
    await this.merchants.create(merchant);

    try {
      await this.users.create(user);
    } catch (error) {
      await this.compensate(merchant.merchantId);
      throw error;
    }

    return {
      merchantId: merchant.merchantId,
      userId: user.userId,
      email: user.email,
    };
  }

  private async compensate(merchantId: string): Promise<void> {
    try {
      await this.merchants.deleteById(merchantId);
    } catch {
      // Best effort only; an orphan merchant without users cannot authenticate.
    }
  }
}
