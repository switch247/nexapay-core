import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';

import type { RevocationStore } from '../../domain/ports/security';
import { REDIS_CLIENT } from '../../domain/ports/tokens';

/**
 * Access tokens are stateless, so logout writes the token id here until its
 * natural expiry. This is what makes immediate revocation possible.
 */
@Injectable()
export class RedisRevocationStore implements RevocationStore {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async revoke(jti: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(
      `revoked:jti:${jti}`,
      '1',
      'EX',
      Math.max(ttlSeconds, 1),
    );
  }

  async isRevoked(jti: string): Promise<boolean> {
    return (await this.redis.exists(`revoked:jti:${jti}`)) === 1;
  }
}
