import { SetMetadata } from '@nestjs/common';

import type { Role } from '@nexapay/contracts';

export {
  IS_PUBLIC_KEY,
  Public,
  RATE_LIMIT_KEY,
  RateLimit,
  SkipRateLimit,
  type RateLimitProfile,
} from '@nexapay/common';

export const ROLES_KEY = 'auth:roles';
export const Roles = (...roles: Role[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

export const REQUIRE_TWO_FACTOR_KEY = 'auth:requireTwoFactor';
/** Requires an enrolled second factor plus a recent TOTP step-up. */
export const RequireTwoFactor = (): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRE_TWO_FACTOR_KEY, true);

export const API_KEY_AUTH_KEY = 'auth:apiKey';
/** Marks machine-to-machine routes authenticated with `X-Api-Key`. */
export const ApiKeyAuth = (): MethodDecorator & ClassDecorator =>
  SetMetadata(API_KEY_AUTH_KEY, true);
