import { Inject, Injectable } from '@nestjs/common';

import { UnauthorizedError } from '../../../domain/errors/domain-error';
import type {
  SecretCipher,
  SingleUseStore,
  TokenIssuer,
  TotpService,
} from '../../../domain/ports/security';
import type { UserRepository } from '../../../domain/ports/repositories';
import {
  CLOCK,
  SECRET_CIPHER,
  SINGLE_USE_STORE,
  TOKEN_ISSUER,
  TOTP_SERVICE,
  USER_REPOSITORY,
  type Clock,
} from '../../../domain/ports/tokens';
import {
  SessionIssuer,
  type IssuedSession,
} from '../../services/session-issuer.service';
import type { User } from '../../../domain/entities/user.entity';

export interface CompleteMfaLoginCommand {
  readonly challengeToken: string;
  readonly code: string;
}

export interface CompleteMfaLoginResult {
  readonly session: IssuedSession;
  readonly user: User;
}

const CHALLENGE_REPLAY_WINDOW = 90;

@Injectable()
export class CompleteMfaLoginUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(TOKEN_ISSUER) private readonly tokens: TokenIssuer,
    @Inject(SECRET_CIPHER) private readonly cipher: SecretCipher,
    @Inject(TOTP_SERVICE) private readonly totp: TotpService,
    @Inject(SINGLE_USE_STORE) private readonly singleUse: SingleUseStore,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessionIssuer: SessionIssuer,
  ) {}

  async execute(
    command: CompleteMfaLoginCommand,
  ): Promise<CompleteMfaLoginResult> {
    const challenge = await this.tokens.verifyMfaChallenge(
      command.challengeToken,
    );

    const isFreshChallenge = await this.singleUse.consume(
      `mfa-challenge:${challenge.jti}`,
      CHALLENGE_REPLAY_WINDOW,
    );

    if (!isFreshChallenge) {
      throw new UnauthorizedError('Verification challenge already used');
    }

    const user = await this.users.findById(challenge.userId);

    if (user === null || !user.isActive()) {
      throw new UnauthorizedError();
    }

    const secretEncrypted = user.twoFactor.secretEncrypted;
    if (!user.hasTwoFactorEnabled() || secretEncrypted === undefined) {
      throw new UnauthorizedError('Two-factor authentication is not enabled');
    }

    let secret: string;
    try {
      secret = this.cipher.decrypt(secretEncrypted);
    } catch {
      throw new UnauthorizedError('Invalid verification code');
    }

    if (!this.totp.verify(secret, command.code)) {
      throw new UnauthorizedError('Invalid verification code');
    }

    const isFreshCode = await this.singleUse.consume(
      `totp:${user.userId}:${command.code}`,
      CHALLENGE_REPLAY_WINDOW,
    );

    if (!isFreshCode) {
      throw new UnauthorizedError('Verification code already used');
    }

    const now = this.clock.now();
    user.markLoggedIn(now);
    await this.users.save(user);

    const session = await this.sessionIssuer.issue(user, {
      amr: ['pwd', 'totp'],
      twoFactorVerifiedAt: Math.floor(now.getTime() / 1_000),
    });

    return { session, user };
  }
}
