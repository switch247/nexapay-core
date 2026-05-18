import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { createGatewayApp } from './support/create-app';
import { resetTestState } from './support/test-state';

describe('api-gateway health (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createGatewayApp();
    await resetTestState(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('exposes a liveness endpoint without the version prefix', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'api-gateway',
      environment: 'test',
    });
    expect(typeof response.body.uptimeSeconds).toBe('number');
  });

  it('does not expose the health endpoint under the API prefix', async () => {
    await request(app.getHttpServer()).get('/api/v1/health').expect(404);
  });
});
