import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { BankWorkerModule } from './bank-worker.module';

const DEFAULT_PORT = 3002;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(BankWorkerModule);
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  await app.listen(port);

  Logger.log(`bank-worker listening on http://localhost:${port}`, 'Bootstrap');
}

void bootstrap();
