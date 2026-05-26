import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';

import { configureApp } from '@nexapay/common';
import {
  HealthCheckRegistry,
  MetricsModule,
  NexaLogger,
  TracingModule,
} from '@nexapay/common';

import { MockBankSoapModule } from './mock-bank-soap.module';

const DEFAULT_PORT = 4010;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(
    MockBankSoapModule,
    { bodyParser: false },
  );
  configureApp(app);
  app.enableShutdownHooks();

  // Structured JSON logging replaces Nest's default logger.
  const logger = app.get(NexaLogger).getLogger();
  logger.setContext('service', 'mock-bank-soap');

  // Distributed tracing: every request gets a span.
  const tracingMiddleware = app.get(TracingModule).middleware;
  app.use((req: Request, res: Response, next: NextFunction) =>
    tracingMiddleware.use(req, res, next),
  );

  // Prometheus metrics: every request is recorded.
  const metricsMiddleware = app.get(MetricsModule).middleware;
  app.use((req: Request, res: Response, next: NextFunction) =>
    metricsMiddleware.use(req, res, next),
  );

  // No external dependencies beyond the in-memory simulator.
  const registry = app.get(HealthCheckRegistry);
  registry.register('simulator', async () => ({
    name: 'simulator',
    status: 'ok' as const,
  }));

  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  await app.listen(port);

  logger.info(`mock-bank-soap listening on http://localhost:${port}`);
}

void bootstrap();
