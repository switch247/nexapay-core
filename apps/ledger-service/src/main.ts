import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';

import { configureApp, type Env } from '@nexapay/common';
import {
  HealthCheckRegistry,
  MetricsModule,
  NexaLogger,
  TracingModule,
} from '@nexapay/common';

import { LedgerServiceModule } from './ledger-service.module';
import { ledgerGrpcOptions } from './presentation/grpc/ledger-grpc.options';

const DEFAULT_PORT = 3001;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(
    LedgerServiceModule,
    { bodyParser: false },
  );
  configureApp(app);
  app.enableShutdownHooks();

  // Structured JSON logging replaces Nest's default logger.
  const logger = app.get(NexaLogger).getLogger();
  logger.setContext('service', 'ledger-service');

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

  // Register readiness checks for ledger dependencies.
  const registry = app.get(HealthCheckRegistry);
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  registry.register('mysql', async () => {
    try {
      const dataSource = app.get('DATA_SOURCE');
      await dataSource.query('SELECT 1');
      return { name: 'mysql', status: 'ok' as const };
    } catch {
      return { name: 'mysql', status: 'down' as const, error: 'unreachable' };
    }
  });

  const grpcPort = config.get('LEDGER_GRPC_PORT', { infer: true });

  app.connectMicroservice(ledgerGrpcOptions(`0.0.0.0:${grpcPort}`));
  await app.startAllMicroservices();

  const port = config.get('PORT', { infer: true }) ?? DEFAULT_PORT;
  await app.listen(port);

  logger.info(
    `ledger-service listening on http://localhost:${port} (gRPC :${grpcPort})`,
  );
}

void bootstrap();
