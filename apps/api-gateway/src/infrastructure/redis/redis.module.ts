import { Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@nexapay/common';
import Redis from 'ioredis';

import {
  RATE_LIMITER,
  REDIS_CLIENT,
  REVOCATION_STORE,
  SINGLE_USE_STORE,
} from '../../domain/ports/tokens';
import { RedisRateLimiter } from './redis-rate-limiter.adapter';
import { RedisRevocationStore } from './redis-revocation.store';
import { RedisSingleUseStore } from './redis-single-use.store';

@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new Redis(config.get('REDIS_URL', { infer: true }), {
          maxRetriesPerRequest: 2,
          enableReadyCheck: true,
          lazyConnect: false,
        }),
    },
    RedisRevocationStore,
    RedisSingleUseStore,
    RedisRateLimiter,
    { provide: REVOCATION_STORE, useExisting: RedisRevocationStore },
    { provide: SINGLE_USE_STORE, useExisting: RedisSingleUseStore },
    { provide: RATE_LIMITER, useExisting: RedisRateLimiter },
  ],
  exports: [REDIS_CLIENT, REVOCATION_STORE, SINGLE_USE_STORE, RATE_LIMITER],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.client.status === 'end') {
      return;
    }

    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
