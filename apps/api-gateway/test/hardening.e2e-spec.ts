import { getConnectionToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection } from 'mongoose';
import type { Response as SupertestResponse } from 'superagent';
import request from 'supertest';

import { createGatewayApp } from './support/create-app';
import { passwordLogin, registerMerchant } from './support/identity';
import {
  resetTestState,
  STRONG_PASSWORD,
  uniqueEmail,
} from './support/test-state';

jest.setTimeout(60_000);

const ALLOWED_ORIGIN = 'http://localhost:5173';

describe('HTTP hardening (e2e)', () => {
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

  beforeAll(async () => {
    app = await createGatewayApp();
    await resetTestState(app);
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it('sets defensive headers and hides the framework fingerprint', async () => {
    const response = await request(server).get('/health').expect(200);

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers['content-security-policy']).toContain(
      "default-src 'self'",
    );
    expect(response.headers['strict-transport-security']).toBeDefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('reflects an allowed CORS origin with credentials', async () => {
    const response = await request(server)
      .get('/health')
      .set('Origin', ALLOWED_ORIGIN)
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBe(
      ALLOWED_ORIGIN,
    );
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('answers preflight requests for allowed origins', async () => {
    const response = await request(server)
      .options('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(
      ALLOWED_ORIGIN,
    );
  });

  it('omits CORS headers for unknown origins', async () => {
    const response = await request(server)
      .get('/health')
      .set('Origin', 'https://evil.example')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects oversized request bodies', async () => {
    const response = await request(server)
      .post('/api/v1/auth/login')
      .send({
        email: 'oversized@example.com',
        password: 'x'.repeat(200_000),
      });

    expect(response.status).toBe(413);
    expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('stores emails only as a blind index plus ciphertext', async () => {
    const email = uniqueEmail('pii');
    const account = await registerMerchant(app, email);
    const connection = app.get<Connection>(getConnectionToken());

    const user = await connection
      .collection('users')
      .findOne({ merchantId: account.merchantId });
    const merchant = await connection
      .collection('merchants')
      .findOne({ merchantId: account.merchantId });

    expect(user).not.toBeNull();
    expect(merchant).not.toBeNull();

    const userRecord = user as unknown as Record<string, unknown>;
    expect(String(userRecord['email'])).toMatch(/^[0-9a-f]{64}$/);
    expect(String(userRecord['emailEncrypted'])).toMatch(/^v1\./);
    expect(JSON.stringify(userRecord)).not.toContain(email);
    expect(JSON.stringify(merchant)).not.toContain(email);

    // The blind index still supports authentication.
    await passwordLogin(app, { email, password: STRONG_PASSWORD }).expect(200);
  });

  it('throttles repeated login attempts and returns Retry-After', async () => {
    await resetTestState(app);
    const email = uniqueEmail('throttle');

    let lastAllowed: SupertestResponse | undefined;
    for (let attempt = 0; attempt < 15; attempt += 1) {
      lastAllowed = await request(server)
        .post('/api/v1/auth/login')
        .send({ email, password: 'Wr0ng-Passw0rd!' })
        .expect(401);
    }

    expect(lastAllowed?.headers['ratelimit-limit']).toBe('15');
    expect(lastAllowed?.headers['ratelimit-remaining']).toBe('0');

    const blocked = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'Wr0ng-Passw0rd!' })
      .expect(429);

    expect(blocked.body.code).toBe('RATE_LIMITED');
    expect(blocked.headers['retry-after']).toMatch(/^\d+$/);
  });

  it('never throttles the liveness probe', async () => {
    for (let probe = 0; probe < 20; probe += 1) {
      await request(server).get('/health').expect(200);
    }
  });
});
