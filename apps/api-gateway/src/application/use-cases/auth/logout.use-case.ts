import { Inject, Injectable } from '@nestjs/common';

import type {
  RefreshTokenService,
  RevocationStore,
} from '../../../domain/ports/security';
import type { SessionRepository } from '../../../domain/ports/repositories';
import {
  CLOCK,
  REFRESH_TOKEN_SERVICE,
  REVOCATION_STORE,
  SESSION_REPOSITORY,
  type Clock,
} from '../../../domain/ports/tokens';
import { SessionIssuer } from '../../services/session-issuer.service';

/**
 * Idempotent logout: missing/invalid cookies still succeed so a client can
 * always clear its local state.
 */
@Injectable()
export class LogoutUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepository,
    @Inject(REFRESH_TOKEN_SERVICE)
    private readonly refreshTokens: RefreshTokenService,
    @Inject(REVOCATION_STORE) private readonly revocations: RevocationStore,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessionIssuer: SessionIssuer,
  ) {}

  async execute(rawRefreshToken: string | undefined): Promise<void> {
    if (rawRefreshToken === undefined || rawRefreshToken.length === 0) {
      return;
    }

    const session = await this.sessions.findByTokenHash(
      this.refreshTokens.hash(rawRefreshToken),
    );

    if (session === null) {
      return;
    }

    await this.revocations.revoke(
      session.accessTokenJti,
      this.sessionIssuer.accessTtlSeconds(),
    );

    if (session.revokedAt === undefined) {
      session.revoke(this.clock.now());
      await this.sessions.save(session);
    }
  }
}
