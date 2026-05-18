import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { ApiGatewayModule } from '../../src/api-gateway.module';
import { bootstrapTestApp } from './test-state';

export async function createGatewayApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [ApiGatewayModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  bootstrapTestApp(app);
  await app.init();

  return app;
}
