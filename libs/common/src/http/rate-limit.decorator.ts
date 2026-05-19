import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_KEY = 'http:rateLimit';

/**
 * Named policies resolved from the environment by the gateway guard. Keeping
 * the decorator declarative means operators can tune thresholds without a
 * redeploy of business code.
 */
export type RateLimitProfile = 'default' | 'auth' | 'machine';

export interface RateLimitMetadata {
  readonly profile: RateLimitProfile;
}

export const RateLimit = (
  profile: RateLimitProfile = 'default',
): MethodDecorator & ClassDecorator => SetMetadata(RATE_LIMIT_KEY, { profile });

/**
 * Opts a route out of rate limiting entirely. Only liveness/readiness probes
 * should use this: they are hit by infrastructure on a fixed schedule.
 */
export const SkipRateLimit = (): MethodDecorator & ClassDecorator =>
  SetMetadata(RATE_LIMIT_KEY, false);
