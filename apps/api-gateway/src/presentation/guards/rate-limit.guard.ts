import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';

import {
  RATE_LIMIT_KEY,
  type Env,
  type RateLimitMetadata,
  type RateLimitProfile,
} from '@nexapay/common';

import { RateLimitExceededError } from '../../domain/errors/domain-error';
import type {
  RateLimitDecision,
  RateLimiter,
} from '../../domain/ports/security';
import { RATE_LIMITER } from '../../domain/ports/tokens';
import { getPrincipal } from '../http/principal';

interface ResolvedPolicy {
  readonly points: number;
  readonly windowSeconds: number;
}

/**
 * Distributed rate limiting. The bucket is scoped to the authenticated user or
 * API key when present, otherwise to the client IP. Login/throttle thresholds
 * are environment-driven so operators can tighten them during an incident.
 *
 * Runs after `JwtAuthGuard`/`ApiKeyAuthGuard` so the principal is available.
 * If Redis is unreachable the guard fails **open** and logs: availability of the
 * edge is preferred over a platform-wide outage, and the failure is visible.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);
  private readonly policies: Readonly<Record<RateLimitProfile, ResolvedPolicy>>;

  constructor(
    private readonly reflector: Reflector,
    @Inject(RATE_LIMITER) private readonly limiter: RateLimiter,
    config: ConfigService<Env, true>,
  ) {
    this.policies = {
      default: {
        points: config.get('RATE_LIMIT_DEFAULT_POINTS', { infer: true }),
        windowSeconds: config.get('RATE_LIMIT_DEFAULT_WINDOW_SECONDS', {
          infer: true,
        }),
      },
      auth: {
        points: config.get('RATE_LIMIT_AUTH_POINTS', { infer: true }),
        windowSeconds: config.get('RATE_LIMIT_AUTH_WINDOW_SECONDS', {
          infer: true,
        }),
      },
      machine: {
        points: config.get('RATE_LIMIT_MACHINE_POINTS', { infer: true }),
        windowSeconds: config.get('RATE_LIMIT_MACHINE_WINDOW_SECONDS', {
          infer: true,
        }),
      },
    };
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    const metadata = this.reflector.getAllAndOverride<
      RateLimitMetadata | false
    >(RATE_LIMIT_KEY, [context.getHandler(), context.getClass()]);

    if (metadata === false) {
      return true;
    }

    const policy = this.policies[metadata?.profile ?? 'default'];
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const key = bucketKey(context, request);

    let decision: RateLimitDecision;
    try {
      decision = await this.limiter.consume({
        key,
        points: policy.points,
        windowSeconds: policy.windowSeconds,
      });
    } catch (error) {
      this.logger.warn(
        `Rate limiter unavailable; allowing request: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return true;
    }

    response.setHeader('RateLimit-Limit', String(decision.limit));
    response.setHeader('RateLimit-Remaining', String(decision.remaining));
    response.setHeader(
      'RateLimit-Reset',
      String(Math.ceil(decision.resetAt.getTime() / 1_000)),
    );

    if (!decision.allowed) {
      throw new RateLimitExceededError(decision.retryAfterSeconds);
    }

    return true;
  }
}

function bucketKey(context: ExecutionContext, request: Request): string {
  const principal = getPrincipal(request);

  const subject =
    principal?.kind === 'user'
      ? `user:${principal.userId}`
      : principal?.kind === 'apiKey'
        ? `key:${principal.apiKeyId}`
        : `ip:${request.ip ?? request.socket.remoteAddress ?? 'unknown'}`;

  return `${context.getClass().name}.${context.getHandler().name}:${subject}`;
}
