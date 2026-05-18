import { Inject, Injectable } from '@nestjs/common';

import type { User } from '../../../domain/entities/user.entity';
import {
  ConflictError,
  UnauthorizedError,
} from '../../../domain/errors/domain-error';
import type {
  PasswordHasher,
  SecretCipher,
  SingleUseStore,
  TotpService,
} from '../../../domain/ports/security';
import type { UserRepository } from '../../../domain/ports/repositories';
import {
  CLOCK,
  SECRET_CIPHER,
  SINGLE_USE_STORE,
  TOTP_SERVICE,
  USER_REPOSITORY,
  type Clock,
} from '../../../domain/ports/tokens';
import { PASSWORD_HASHER } from '../../../domain/ports/tokens';

const REPLAY_WINDOW_SECONDS = 90;

export interface TwoFactorSetupResult {
  readonly secret: string;
  readonly otpauthUrl: string;
}

@Injectable()
export class StartTwoFactorUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(SECRET_CIPHER) private readonly cipher: SecretCipher,
    @Inject(TOTP_SERVICE) private readonly totp: TotpService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(userId: string): Promise<TwoFactorSetupResult> {
    const user = await this.loadUser(userId);

    if (user.hasTwoFactorEnabled()) {
      throw new ConflictError('Two-factor authentication is already enabled');
    }

    const secret = this.totp.generateSecret();
    user.stageTwoFactorSecret(this.cipher.encrypt(secret), this.clock.now());
    await this.users.save(user);

    return {
      secret,
      otpauthUrl: this.totp.buildOtpAuthUrl(secret, user.email),
    };
  }

  private async loadUser(userId: string): Promise<User> {
    const user = await this.users.findById(userId);
    if (user === null || !user.isActive()) {
      throw new UnauthorizedError();
    }
    return user;
  }
}

@Injectable()
export class ConfirmTwoFactorUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(SECRET_CIPHER) private readonly cipher: SecretCipher,
    @Inject(TOTP_SERVICE) private readonly totp: TotpService,
    @Inject(SINGLE_USE_STORE) private readonly singleUse: SingleUseStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(userId: string, code: string): Promise<void> {
    const user = await this.users.findById(userId);

    if (user === null || !user.isActive()) {
      throw new UnauthorizedError();
    }

    if (user.hasTwoFactorEnabled()) {
      throw new ConflictError('Two-factor authentication is already enabled');
    }

    const secretEncrypted = user.twoFactor.secretEncrypted;
    if (secretEncrypted === undefined) {
      throw new ConflictError('Start two-factor setup before confirming');
    }

    const secret = this.decryptOrFail(secretEncrypted);

    if (!this.totp.verify(secret, code)) {
      throw new UnauthorizedError('Invalid verification code');
    }

    const isFresh = await this.singleUse.consume(
      `totp-setup:${userId}:${code}`,
      REPLAY_WINDOW_SECONDS,
    );

    if (!isFresh) {
      throw new UnauthorizedError('Verification code already used');
    }

    user.enableTwoFactor(secretEncrypted, this.clock.now());
    await this.users.save(user);
  }

  private decryptOrFail(secretEncrypted: string): string {
    try {
      return this.cipher.decrypt(secretEncrypted);
    } catch {
      throw new UnauthorizedError('Invalid verification code');
    }
  }
}

@Injectable()
export class DisableTwoFactorUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(SECRET_CIPHER) private readonly cipher: SecretCipher,
    @Inject(TOTP_SERVICE) private readonly totp: TotpService,
    @Inject(SINGLE_USE_STORE) private readonly singleUse: SingleUseStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(userId: string, password: string, code: string): Promise<void> {
    const user = await this.users.findById(userId);

    if (user === null || !user.isActive()) {
      throw new UnauthorizedError();
    }

    if (!user.hasTwoFactorEnabled()) {
      throw new ConflictError('Two-factor authentication is not enabled');
    }

    const passwordMatches = await this.hasher.verify(
      password,
      user.passwordHash,
    );

    if (!passwordMatches) {
      // Note: the login endpoint intentionally avoids revealing which factor
      // failed; this endpoint is already authenticated, so it can be explicit.
      throw new UnauthorizedError('Invalid credentials');
    }

    const secretEncrypted = user.twoFactor.secretEncrypted;
    if (secretEncrypted === undefined) {
      throw new UnauthorizedError('Invalid verification code');
    }

    let secret: string;
    try {
      secret = this.cipher.decrypt(secretEncrypted);
    } catch {
      throw new UnauthorizedError('Invalid verification code');
    }

    if (!this.totp.verify(secret, code)) {
      throw new UnauthorizedError('Invalid verification code');
    }

    const isFresh = await this.singleUse.consume(
      `totp-disable:${userId}:${code}`,
      REPLAY_WINDOW_SECONDS,
    );

    if (!isFresh) {
      throw new UnauthorizedError('Verification code already used');
    }

    user.disableTwoFactor(this.clock.now());
    await this.users.save(user);
  }
}
