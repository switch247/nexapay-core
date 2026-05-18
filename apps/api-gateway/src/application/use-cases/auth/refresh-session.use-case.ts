import { Inject, Injectable } from '@nestjs/common';

import type { User } from '../../../domain/entities/user.entity';
import { UnauthorizedError } from '../../../domain/errors/domain-error';
import type {
  RefreshTokenService,
  RevocationStore,
} from '../../../domain/ports/security';
import type {
  SessionRepository,
  UserRepository,
} from '../../../domain/ports/repositories';
import {
  CLOCK,
  REFRESH_TOKEN_SERVICE,
  REVOCATION_STORE,
  SESSION_REPOSITORY,
  USER_REPOSITORY,
  type Clock,
} from '../../../domain/ports/tokens';
import {
  SessionIssuer,
  type IssuedSession,
} from '../../services/session-issuer.service';

export interface RefreshResult {
  readonly session: IssuedSession;
  readonly user: User;
}

@Injectable()
export class RefreshSessionUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(REFRESH_TOKEN_SERVICE)
    private readonly refreshTokens: RefreshTokenService,
    @Inject(REVOCATION_STORE) private readonly revocations: RevocationStore,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessionIssuer: SessionIssuer,
  ) {}

  async execute(rawRefreshToken: string): Promise<RefreshResult> {
    const now = this.clock.now();
    const current = await this.sessions.findByTokenHash(
      this.refreshTokens.hash(rawRefreshToken),
    );

    if (current === null) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    // A rotated or revoked token coming back is the classic refresh-token theft
    // signal: burn the whole family instead of silently failing.
    if (current.revokedAt !== undefined) {
      await this.revokeFamily(current.familyId, now);
      throw new UnauthorizedError('Refresh token reuse detected');
    }

    if (current.expiresAt <= now) {
      throw new UnauthorizedError('Refresh token expired');
    }

    const user = await this.users.findById(current.userId);

    if (user === null || !user.isActive()) {
      await this.revokeFamily(current.familyId, now);
      throw new UnauthorizedError();
    }

    const next = await this.sessionIssuer.issue(user, {
      amr: current.amr,
      familyId: current.familyId,
      ...(current.twoFactorVerifiedAt !== undefined
        ? { twoFactorVerifiedAt: current.twoFactorVerifiedAt }
        : {}),
    });

    current.revoke(now, next.sessionId);
    await this.sessions.save(current);

    return { session: next, user };
  }

  private async revokeFamily(familyId: string, now: Date): Promise<void> {
    const family = await this.sessions.findByFamily(familyId);
    const accessTtl = this.sessionIssuer.accessTtlSeconds();

    for (const session of family) {
      await this.revocations.revoke(session.accessTokenJti, accessTtl);

      if (session.revokedAt === undefined) {
        session.revoke(now);
        await this.sessions.save(session);
      }
    }
  }
}
