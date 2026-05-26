import { Controller, Get } from '@nestjs/common';
import type { Response } from 'express';

import { MetricsService } from './metrics.service';

/**
 * Prometheus scrape endpoint. Returns the OpenMetrics text format.
 */
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  getMetrics(res: Response): void {
    res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(this.metrics.render());
  }
}
