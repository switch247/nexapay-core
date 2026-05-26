import {
  Injectable,
  NestMiddleware,
  Logger as NestLogger,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { MetricsService } from './metrics.service';

/**
 * Express middleware that records HTTP request count and duration metrics
 * for Prometheus scraping.
 */
@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  private readonly logger = new NestLogger(MetricsMiddleware.name);

  constructor(private readonly metrics: MetricsService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const route = req.route?.path ?? req.url;
    const startTime = Date.now();

    res.on('finish', () => {
      const status = String(res.statusCode);
      const durationMs = Date.now() - startTime;

      try {
        this.metrics.httpRequestsTotal({
          method: req.method,
          route,
          status,
        });
        this.metrics.httpRequestDuration(durationMs, {
          method: req.method,
          route,
        });
      } catch (error) {
        this.logger.warn('Failed to record HTTP metrics', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });

    next();
  }
}
