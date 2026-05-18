import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { configureApp } from '@nexapay/common';

import { ApiGatewayModule } from './api-gateway.module';

const DEFAULT_PORT = 3000;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(ApiGatewayModule);
  configureApp(app);
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  await app.listen(port);

  Logger.log(`api-gateway listening on http://localhost:${port}`, 'Bootstrap');
}

void bootstrap();
