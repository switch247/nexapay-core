import {
  Injectable,
  NestMiddleware,
  Logger as NestLogger,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { Tracer } from '../tracing/tracer';

const TRACE_ID_HEADER = 'x-trace-id';
const SPAN_ID_HEADER = 'x-span-id';

/**
 * Express middleware that creates a trace span for each incoming request.
 * Trace context is extracted from `X-Trace-Id` / `X-Span-Id` headers so a
 * call chain across gateway → ledger → worker shares one trace. The span is
 * ended when the response finishes.
 */
@Injectable()
export class TracingMiddleware implements NestMiddleware {
  private readonly logger = new NestLogger(TracingMiddleware.name);

  constructor(private readonly tracer: Tracer) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const traceId = req.headers[TRACE_ID_HEADER] as string | undefined;
    const spanId = req.headers[SPAN_ID_HEADER] as string | undefined;

    let parentContext;
    if (traceId !== undefined && spanId !== undefined) {
      parentContext = {
        traceId,
        spanId,
        parentSpanId: req.headers['x-parent-span-id'] as string | undefined,
      };
    }

    const span = this.tracer.startSpan(
      `${req.method} ${req.route?.path ?? req.url}`,
      { parent: parentContext },
    );

    span.setAttribute('http.method', req.method);
    span.setAttribute('http.route', req.route?.path ?? req.url);
    span.setAttribute('http.status_code', 0); // updated on finish

    // Propagate trace context downstream.
    req.headers[TRACE_ID_HEADER] = span.traceId;
    req.headers[SPAN_ID_HEADER] = span.spanId;
    if (span.parentSpanId !== undefined) {
      req.headers['x-parent-span-id'] = span.parentSpanId;
    }

    const startTime = Date.now();

    res.on('finish', () => {
      span.setAttribute('http.status_code', res.statusCode);
      span.setAttribute('http.duration_ms', Date.now() - startTime);
      span.end();

      this.logger.debug('Request completed', {
        method: req.method,
        path: req.route?.path ?? req.url,
        statusCode: res.statusCode,
        durationMs: Date.now() - startTime,
        traceId: span.traceId,
        spanId: span.spanId,
      });
    });

    next();
  }
}
