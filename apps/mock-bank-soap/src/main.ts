import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { configureApp } from '@nexapay/common';

import { MockBankSoapModule } from './mock-bank-soap.module';

const DEFAULT_PORT = 4010;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(
    MockBankSoapModule,
    { bodyParser: false },
  );
  configureApp(app);
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  await app.listen(port);

  Logger.log(
    `mock-bank-soap listening on http://localhost:${port}`,
    'Bootstrap',
  );
}

void bootstrap();
