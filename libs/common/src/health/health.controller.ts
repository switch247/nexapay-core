import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';
import { Public } from '../http/public.decorator';
import { SkipRateLimit } from '../http/rate-limit.decorator';
import { HEALTH_ROUTE, type ServiceHealth } from './health.types';

/**
 * Liveness endpoint shared by all four services. Readiness checks (MySQL,
 * Mongo, Redis, Kafka) are added in the observability milestone.
 */
@Public()
@SkipRateLimit()
@Controller(HEALTH_ROUTE)
export class HealthController {
  constructor(private readonly configService: ConfigService<Env, true>) {}

  @Get()
  getHealth(): ServiceHealth {
    return {
      status: 'ok',
      service: this.configService.get('SERVICE_NAME', { infer: true }),
      environment: this.configService.get('NODE_ENV', { infer: true }),
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
