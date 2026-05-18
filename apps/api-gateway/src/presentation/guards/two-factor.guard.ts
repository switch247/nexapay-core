import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import type { Env } from '@nexapay/common';

import {
  ForbiddenError,
  MFA_ENROLLMENT_REQUIRED_MESSAGE,
  MFA_REQUIRED_MESSAGE,
} from '../../domain/errors/domain-error';
import { REQUIRE_TWO_FACTOR_KEY } from '../decorators/auth.decorators';
import { getPrincipal } from '../http/principal';

const CLOCK_SKEW_SECONDS = 60;

/**
 * Sensitive operations require both enrollment and a recent TOTP step-up, so a
 * stolen access token alone cannot rotate keys or take over a merchant.
 */
@Injectable()
export class TwoFactorGuard implements CanActivate {
  private readonly stepUpTtlSeconds: number;

  constructor(
    private readonly reflector: Reflector,
    config: ConfigService<Env, true>,
  ) {
    this.stepUpTtlSeconds = config.get('MFA_STEP_UP_TTL_SECONDS', {
      infer: true,
    });
  }

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_TWO_FACTOR_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (required !== true) {
      return true;
    }

    const principal = getPrincipal(
      context.switchToHttp().getRequest<Request>(),
    );

    if (principal === undefined || principal.kind !== 'user') {
      throw new ForbiddenError('This operation requires a signed-in user');
    }

    if (!principal.twoFactorEnabled) {
      throw new ForbiddenError(
        MFA_ENROLLMENT_REQUIRED_MESSAGE,
        'MFA_ENROLLMENT_REQUIRED',
      );
    }

    const verifiedAt = principal.twoFactorVerifiedAt;

    if (!principal.amr.includes('totp') || verifiedAt === undefined) {
      throw new ForbiddenError(MFA_REQUIRED_MESSAGE, 'MFA_REQUIRED');
    }

    const ageSeconds = Date.now() / 1_000 - verifiedAt;

    if (
      ageSeconds > this.stepUpTtlSeconds ||
      ageSeconds < -CLOCK_SKEW_SECONDS
    ) {
      throw new ForbiddenError(MFA_REQUIRED_MESSAGE, 'MFA_REQUIRED');
    }

    return true;
  }
}
