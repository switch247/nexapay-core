import { Module } from '@nestjs/common';

import { NexaLogger } from './logger.module';

/**
 * Provides the structured `NexaLogger` service with JSON output, secret
 * redaction and request-scoped context (trace ID, merchant ID).
 */
@Module({
  providers: [NexaLogger],
  exports: [NexaLogger],
})
export class LoggingModule {}
