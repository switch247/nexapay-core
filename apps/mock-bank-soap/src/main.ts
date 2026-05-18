import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { MockBankSoapModule } from './mock-bank-soap.module';

const DEFAULT_PORT = 4010;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(MockBankSoapModule);
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  await app.listen(port);

  Logger.log(
    `mock-bank-soap listening on http://localhost:${port}`,
    'Bootstrap',
  );
}

void bootstrap();
