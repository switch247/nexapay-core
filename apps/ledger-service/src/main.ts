import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { LedgerServiceModule } from './ledger-service.module';

const DEFAULT_PORT = 3001;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(LedgerServiceModule);
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  await app.listen(port);

  Logger.log(
    `ledger-service listening on http://localhost:${port}`,
    'Bootstrap',
  );
}

void bootstrap();
