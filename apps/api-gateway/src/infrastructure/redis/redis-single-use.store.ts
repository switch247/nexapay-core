import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';

import type { SingleUseStore } from '../../domain/ports/security';
import { REDIS_CLIENT } from '../../domain/ports/tokens';

/**
 * `SET NX EX` is atomic, so two concurrent requests carrying the same TOTP code
 * or MFA challenge cannot both succeed.
 */
@Injectable()
export class RedisSingleUseStore implements SingleUseStore {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async consume(key: string, ttlSeconds: number): Promise<boolean> {
    const result = await this.redis.set(
      `single-use:${key}`,
      '1',
      'EX',
      Math.max(ttlSeconds, 1),
      'NX',
    );

    return result === 'OK';
  }
}
