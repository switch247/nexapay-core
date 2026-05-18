import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { UnauthorizedError } from '../../domain/errors/domain-error';
import type { RevocationStore, TokenIssuer } from '../../domain/ports/security';
import type { UserRepository } from '../../domain/ports/repositories';
import {
  REVOCATION_STORE,
  TOKEN_ISSUER,
  USER_REPOSITORY,
} from '../../domain/ports/tokens';
import { IS_PUBLIC_KEY } from '../decorators/auth.decorators';
import { setPrincipal, type UserPrincipal } from '../http/principal';
import { extractBearerToken } from './bearer-token';

/**
 * Default-deny: every route requires a valid access token unless it is
 * explicitly annotated with `@Public()`.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(TOKEN_ISSUER) private readonly tokens: TokenIssuer,
    @Inject(REVOCATION_STORE) private readonly revocations: RevocationStore,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic === true) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = extractBearerToken(request.headers.authorization);

    if (token === undefined) {
      throw new UnauthorizedError('Missing access token');
    }

    const claims = await this.tokens.verifyAccess(token);

    if (await this.revocations.isRevoked(claims.jti)) {
      throw new UnauthorizedError('Access token has been revoked');
    }

    // Tokens are short lived, but suspension must take effect immediately.
    const user = await this.users.findById(claims.sub);

    if (user === null || !user.isActive()) {
      throw new UnauthorizedError('Account is not active');
    }

    if (user.merchantId !== claims.mid) {
      throw new UnauthorizedError('Token no longer matches the account');
    }

    const principal: UserPrincipal = {
      kind: 'user',
      userId: user.userId,
      merchantId: user.merchantId,
      role: claims.role,
      sessionId: claims.sid,
      accessTokenJti: claims.jti,
      amr: claims.amr,
      ...(claims.tfaAt !== undefined
        ? { twoFactorVerifiedAt: claims.tfaAt }
        : {}),
      twoFactorEnabled: user.hasTwoFactorEnabled(),
    };

    setPrincipal(request, principal);

    return true;
  }
}
