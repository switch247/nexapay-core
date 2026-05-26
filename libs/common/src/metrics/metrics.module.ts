import { Module } from '@nestjs/common';

import { MetricsController } from './metrics.controller';
import { MetricsMiddleware } from './metrics.middleware';
import { MetricsService } from './metrics.service';

/**
 * Provides `MetricsService` and installs `MetricsMiddleware` globally so
 * every HTTP request is recorded. Exposes `GET /metrics` for Prometheus
 * scraping.
 */
@Module({
  providers: [MetricsService, MetricsMiddleware],
  exports: [MetricsService, MetricsMiddleware],
  controllers: [MetricsController],
})
export class MetricsModule {
  constructor(
    private readonly metrics: MetricsService,
    public readonly middleware: MetricsMiddleware,
  ) {}
}
