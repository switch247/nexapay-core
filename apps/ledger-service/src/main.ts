import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { configureApp, type Env } from '@nexapay/common';

import { LedgerServiceModule } from './ledger-service.module';
import { ledgerGrpcOptions } from './presentation/grpc/ledger-grpc.options';

const DEFAULT_PORT = 3001;

/**
 * Hybrid bootstrap: the ledger exposes REST for diagnostics and the internal
 * HTTP fallback, and gRPC as the primary inter-service transport (M7).
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(
    LedgerServiceModule,
    { bodyParser: false },
  );
  configureApp(app);
  app.enableShutdownHooks();

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const grpcPort = config.get('LEDGER_GRPC_PORT', { infer: true });

  app.connectMicroservice(ledgerGrpcOptions(`0.0.0.0:${grpcPort}`));
  await app.startAllMicroservices();

  const port = config.get('PORT', { infer: true }) ?? DEFAULT_PORT;
  await app.listen(port);

  Logger.log(
    `ledger-service listening on http://localhost:${port} (gRPC :${grpcPort})`,
    'Bootstrap',
  );
}

void bootstrap();
