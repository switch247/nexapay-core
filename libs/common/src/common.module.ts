import { Module } from '@nestjs/common';

import { NexaConfigModule } from './config/nexa-config.module';
import { HealthCheckRegistry } from './health/registry';
import { HealthController } from './health/health.controller';
import { MetricsController } from './metrics/metrics.controller';
import { MetricsModule } from './metrics/metrics.module';
import { LoggingModule } from './logging/logging.module';
import { TracingModule } from './tracing/tracing.module';

/**
 * Cross-cutting module imported by every application: validated configuration,
 * health endpoint (liveness + readiness), structured logging, Prometheus
 * metrics and distributed tracing.
 */
@Module({
  imports: [NexaConfigModule, LoggingModule, MetricsModule, TracingModule],
  controllers: [HealthController, MetricsController],
  providers: [HealthCheckRegistry],
  exports: [HealthCheckRegistry],
})
export class CommonModule {}
