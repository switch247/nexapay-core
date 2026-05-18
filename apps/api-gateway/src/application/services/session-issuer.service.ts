import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

import type { AuthMethod } from '@nexapay/contracts';
import type { Env } from '@nexapay/common';

import { Session } from '../../domain/entities/session.entity';
import type { User } from '../../domain/entities/user.entity';
import type {
  RefreshTokenService,
  TokenIssuer,
} from '../../domain/ports/security';
import type { SessionRepository } from '../../domain/ports/repositories';
import {
  CLOCK,
  REFRESH_TOKEN_SERVICE,
  SESSION_REPOSITORY,
  TOKEN_ISSUER,
  type Clock,
} from '../../domain/ports/tokens';

export interface IssuedSession {
  readonly accessToken: string;
  readonly accessTokenJti: string;
  readonly accessTokenExpiresInSeconds: number;
  readonly refreshToken: string;
  readonly refreshTokenExpiresAt: Date;
  readonly sessionId: string;
  readonly familyId: string;
}

/**
 * Single place that mints access tokens together with their rotating refresh
 * session, so login, MFA completion and refresh all behave identically.
 */
@Injectable()
export class SessionIssuer {
  constructor(
    @Inject(TOKEN_ISSUER) private readonly tokens: TokenIssuer,
    @Inject(REFRESH_TOKEN_SERVICE)
    private readonly refreshTokens: RefreshTokenService,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async issue(
    user: User,
    options: {
      amr: readonly AuthMethod[];
      familyId?: string;
      twoFactorVerifiedAt?: number;
    },
  ): Promise<IssuedSession> {
    const accessTtl = this.config.get('JWT_ACCESS_TTL_SECONDS', {
      infer: true,
    });
    const refreshTtlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', {
      infer: true,
    });

    const sessionId = randomUUID();

    const access = await this.tokens.issueAccess(
      {
        sid: sessionId,
        sub: user.userId,
        mid: user.merchantId,
        role: user.role,
        amr: options.amr,
        ...(options.twoFactorVerifiedAt !== undefined
          ? { tfaAt: options.twoFactorVerifiedAt }
          : {}),
      },
      accessTtl,
    );

    const refresh = this.refreshTokens.generate();
    const now = this.clock.now();
    const refreshTokenExpiresAt = new Date(
      now.getTime() + refreshTtlDays * 24 * 60 * 60 * 1_000,
    );

    const familyId = options.familyId ?? randomUUID();

    await this.sessions.create(
      Session.rehydrate({
        sessionId,
        userId: user.userId,
        merchantId: user.merchantId,
        familyId,
        tokenHash: refresh.hash,
        accessTokenJti: access.jti,
        amr: options.amr,
        ...(options.twoFactorVerifiedAt !== undefined
          ? { twoFactorVerifiedAt: options.twoFactorVerifiedAt }
          : {}),
        expiresAt: refreshTokenExpiresAt,
        createdAt: now,
      }),
    );

    return {
      accessToken: access.token,
      accessTokenJti: access.jti,
      accessTokenExpiresInSeconds: accessTtl,
      refreshToken: refresh.token,
      refreshTokenExpiresAt,
      sessionId,
      familyId,
    };
  }

  accessTtlSeconds(): number {
    return this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }
}
