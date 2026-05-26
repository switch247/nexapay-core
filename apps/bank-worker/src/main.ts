import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import type { Request, Response, NextFunction } from 'express';

import { configureApp } from '@nexapay/common';
import {
  HealthCheckRegistry,
  MetricsModule,
  NexaLogger,
  TracingModule,
} from '@nexapay/common';

import { BankWorkerModule } from './bank-worker.module';

const DEFAULT_PORT = 3002;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(
    BankWorkerModule,
    { bodyParser: false },
  );
  configureApp(app);
  app.enableShutdownHooks();

  // Structured JSON logging replaces Nest's default logger.
  const logger = app.get(NexaLogger).getLogger();
  logger.setContext('service', 'bank-worker');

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

  // Register readiness checks for worker dependencies.
  const registry = app.get(HealthCheckRegistry);

  registry.register('mongo', async () => {
    try {
      const connection = app.get<Connection>(getConnectionToken());
      if (connection.db === undefined) {
        return { name: 'mongo', status: 'down' as const, error: 'no db' };
      }
      await connection.db.admin().ping();
      return { name: 'mongo', status: 'ok' as const };
    } catch {
      return { name: 'mongo', status: 'down' as const, error: 'unreachable' };
    }
  });

  registry.register('kafka', async () => {
    if (process.env.KAFKA_ENABLED !== 'true') {
      return { name: 'kafka', status: 'ok' as const };
    }
    return {
      name: 'kafka',
      status: 'degraded' as const,
      error: 'client not implemented',
    };
  });

  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  await app.listen(port);

  logger.info(`bank-worker listening on http://localhost:${port}`);
}

void bootstrap();
