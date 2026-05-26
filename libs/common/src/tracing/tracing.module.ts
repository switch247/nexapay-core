import { Module } from '@nestjs/common';

import { Tracer } from './tracer';
import { TracingMiddleware } from './tracing.middleware';

/**
 * Provides a `Tracer` and installs `TracingMiddleware` globally so every
 * HTTP request gets a span. The same tracer instance is shared across
 * services when they communicate via HTTP headers.
 */
@Module({
  providers: [Tracer],
  exports: [Tracer],
})
export class TracingModule {
  readonly middleware: TracingMiddleware;

  constructor(private readonly tracer: Tracer) {
    this.middleware = new TracingMiddleware(this.tracer);
  }
}
