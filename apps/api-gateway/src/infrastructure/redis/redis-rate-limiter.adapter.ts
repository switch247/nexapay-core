import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type Redis from 'ioredis';

import type {
  RateLimitDecision,
  RateLimitRequest,
  RateLimiter,
} from '../../domain/ports/security';
import { REDIS_CLIENT } from '../../domain/ports/tokens';

/**
 * Atomic fixed-window counter. `INCR` and the first `PEXPIRE` run in one Lua
 * script so two replicas cannot both observe "first request" and fight over the
 * TTL. The counter key is hashed so IPs/principal ids never appear verbatim in
 * Redis keys.
 */
const CONSUME_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

@Injectable()
export class RedisRateLimiter implements RateLimiter {
  constructor(@Inject(REDIS_CLIENT) private readonly client: Redis) {}

  async consume(request: RateLimitRequest): Promise<RateLimitDecision> {
    const digest = createHash('sha256')
      .update(request.key, 'utf8')
      .digest('hex')
      .slice(0, 32);
    const windowMs = request.windowSeconds * 1_000;

    const result: unknown = await this.client.eval(
      CONSUME_SCRIPT,
      1,
      `ratelimit:${digest}`,
      String(windowMs),
    );
    const [count, ttlMs] = parseConsumeResult(result);
    const ttl = Math.max(ttlMs, 0);

    return {
      allowed: count <= request.points,
      limit: request.points,
      remaining: Math.max(0, request.points - count),
      resetAt: new Date(Date.now() + ttl),
      retryAfterSeconds: Math.max(1, Math.ceil(ttl / 1_000)),
    };
  }
}

function parseConsumeResult(result: unknown): [number, number] {
  if (
    Array.isArray(result) &&
    result.length >= 2 &&
    typeof result[0] === 'number' &&
    typeof result[1] === 'number'
  ) {
    return [result[0], result[1]];
  }

  throw new Error('Unexpected rate limit script result');
}
