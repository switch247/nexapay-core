import { Module } from '@nestjs/common';

import { NexaConfigModule } from './config/nexa-config.module';
import { HealthController } from './health/health.controller';

/**
 * Cross-cutting module imported by every application: validated configuration,
 * health endpoint, and (in later milestones) logging, correlation ids, locks.
 */
@Module({
  imports: [NexaConfigModule],
  controllers: [HealthController],
})
export class CommonModule {}
