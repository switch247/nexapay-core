import { Inject, Injectable } from '@nestjs/common';

import type { AuthMethod } from '@nexapay/contracts';

import { UnauthorizedError } from '../../../domain/errors/domain-error';
import type { PasswordHasher } from '../../../domain/ports/security';
import type { UserRepository } from '../../../domain/ports/repositories';
import {
  CLOCK,
  PASSWORD_HASHER,
  TOKEN_ISSUER,
  USER_REPOSITORY,
  type Clock,
} from '../../../domain/ports/tokens';
import type { TokenIssuer } from '../../../domain/ports/security';
import { Email } from '../../../domain/value-objects/email.vo';
import {
  SessionIssuer,
  type IssuedSession,
} from '../../services/session-issuer.service';
import type { User } from '../../../domain/entities/user.entity';

export interface LoginCommand {
  readonly email: string;
  readonly password: string;
}

export interface LoginMfaChallenge {
  readonly mfaRequired: true;
  readonly challengeToken: string;
  readonly challengeExpiresAt: Date;
}

export interface LoginSuccess {
  readonly mfaRequired: false;
  readonly session: IssuedSession;
  readonly user: User;
}

export type LoginResult = LoginMfaChallenge | LoginSuccess;

const DEFAULT_AMR: readonly AuthMethod[] = ['pwd'];

@Injectable()
export class LoginUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(TOKEN_ISSUER) private readonly tokens: TokenIssuer,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessionIssuer: SessionIssuer,
  ) {}

  async execute(command: LoginCommand): Promise<LoginResult> {
    const email = this.normalizeEmail(command.email);
    const user = await this.users.findByEmail(email);

    if (user === null) {
      // Constant-work comparison so unknown emails do not stand out by timing.
      await this.hasher.verifyDummy(command.password);
      throw new UnauthorizedError();
    }

    const passwordMatches = await this.hasher.verify(
      command.password,
      user.passwordHash,
    );

    if (!passwordMatches) {
      throw new UnauthorizedError();
    }

    if (!user.isActive()) {
      throw new UnauthorizedError();
    }

    if (user.hasTwoFactorEnabled()) {
      const challenge = await this.tokens.issueMfaChallenge({
        userId: user.userId,
        merchantId: user.merchantId,
      });

      return {
        mfaRequired: true,
        challengeToken: challenge.token,
        challengeExpiresAt: challenge.expiresAt,
      };
    }

    const now = this.clock.now();
    user.markLoggedIn(now);
    await this.users.save(user);

    const session = await this.sessionIssuer.issue(user, { amr: DEFAULT_AMR });

    return { mfaRequired: false, session, user };
  }

  private normalizeEmail(raw: string): string {
    try {
      return Email.create(raw).value;
    } catch {
      throw new UnauthorizedError();
    }
  }
}
