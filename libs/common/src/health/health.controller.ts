import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';
import { Public } from '../http/public.decorator';
import { SkipRateLimit } from '../http/rate-limit.decorator';
import { HEALTH_ROUTE, type ServiceHealth } from './health.types';
import { HealthCheckRegistry } from './registry';

/**
 * Liveness and readiness endpoint shared by all four services.
 *
 * Liveness: the service process itself is up.
 * Readiness: each registered dependency (Mongo, Redis, MySQL, Kafka) is
 * reachable. A `down` dependency returns overall status `down` and HTTP
 * 503 so load balancers stop sending traffic.
 */
@Public()
@SkipRateLimit()
@Controller(HEALTH_ROUTE)
export class HealthController {
  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly registry: HealthCheckRegistry,
  ) {}

  @Get()
  async getHealth(): Promise<ServiceHealth> {
    const results = await this.registry.runAll();
    const status = this.registry.aggregate(results);

    return {
      status,
      service: this.configService.get('SERVICE_NAME', { infer: true }),
      environment: this.configService.get('NODE_ENV', { infer: true }),
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      checks: results,
    };
  }
}
