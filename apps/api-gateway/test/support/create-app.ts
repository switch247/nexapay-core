import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { ApiGatewayModule } from '../../src/api-gateway.module';
import { bootstrapTestApp } from './test-state';

export async function createGatewayApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [ApiGatewayModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  bootstrapTestApp(app);
  await app.init();

  return app;
}
