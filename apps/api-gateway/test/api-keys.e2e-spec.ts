import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import type { TotpService } from '../src/domain/ports/security';
import { TOTP_SERVICE } from '../src/domain/ports/tokens';
import { createGatewayApp } from './support/create-app';
import {
  enrollTwoFactor,
  loginWithTotp,
  passwordLogin,
  registerAndLogin,
  registerMerchant,
  type MerchantAccount,
} from './support/identity';
import { resetTestState } from './support/test-state';

jest.setTimeout(60_000);

describe('merchant API keys (e2e)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let totp: TotpService;
  let account: MerchantAccount;
  let accessToken: string;
  let testKeyId: string;
  let testKeySecret: string;
  let rotatedKeyId: string;
  let rotatedKeySecret: string;

  beforeAll(async () => {
    app = await createGatewayApp();
    await resetTestState(app);
    server = app.getHttpServer();
    totp = app.get<TotpService>(TOTP_SERVICE);

    account = await registerMerchant(app);
    const passwordSession = await passwordLogin(app, account).expect(200);
    const secret = await enrollTwoFactor(
      app,
      String(passwordSession.body.accessToken),
      totp,
    );
    const stepUp = await loginWithTotp(app, account, secret, totp);
    accessToken = stepUp.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates a key and returns the secret exactly once', async () => {
    const response = await request(server)
      .post(`/api/v1/merchants/${account.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Server integration', environment: 'TEST' })
      .expect(201);

    testKeyId = String(response.body.apiKeyId);
    testKeySecret = String(response.body.secret);

    expect(testKeySecret).toMatch(/^np_test_/);
    expect(response.body).toMatchObject({
      environment: 'TEST',
      status: 'ACTIVE',
    });
    expect(response.body.masked).toContain(response.body.lastFour);
    expect(response.body.keyHash).toBeUndefined();
    expect(response.body.scopes).toEqual(['payments:read', 'payments:write']);
  });

  it('lists keys without ever exposing secrets', async () => {
    const response = await request(server)
      .get(`/api/v1/merchants/${account.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].apiKeyId).toBe(testKeyId);
    expect(response.body.data[0].secret).toBeUndefined();
    expect(response.body.data[0].masked).toBeDefined();
  });

  it('authenticates machine requests with the key', async () => {
    const response = await request(server)
      .get('/api/v1/merchant/me')
      .set('X-Api-Key', testKeySecret)
      .expect(200);

    expect(response.body.merchant).toMatchObject({
      merchantId: account.merchantId,
    });
    expect(response.body.apiKey).toMatchObject({
      apiKeyId: testKeyId,
      environment: 'TEST',
    });
  });

  it('does not accept a JWT in place of an API key', async () => {
    await request(server)
      .get('/api/v1/merchant/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);
  });

  it.each([
    ['missing', undefined],
    ['malformed', 'not-a-key'],
    ['well-formed but unknown', `np_test_${'a'.repeat(24)}`],
  ])('rejects a %s key', async (_label, value) => {
    const call = request(server).get('/api/v1/merchant/me');
    if (value !== undefined) {
      call.set('X-Api-Key', value);
    }

    const response = await call.expect(401);
    expect(response.body.code).toBe('UNAUTHORIZED');
  });

  it('rotates a key and invalidates the previous secret', async () => {
    const response = await request(server)
      .post(
        `/api/v1/merchants/${account.merchantId}/api-keys/${testKeyId}/rotate`,
      )
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);

    rotatedKeyId = String(response.body.apiKeyId);
    rotatedKeySecret = String(response.body.secret);

    expect(rotatedKeyId).not.toBe(testKeyId);
    expect(rotatedKeySecret).toMatch(/^np_test_/);
    expect(rotatedKeySecret).not.toBe(testKeySecret);

    await request(server)
      .get('/api/v1/merchant/me')
      .set('X-Api-Key', testKeySecret)
      .expect(401);

    await request(server)
      .get('/api/v1/merchant/me')
      .set('X-Api-Key', rotatedKeySecret)
      .expect(200);

    const list = await request(server)
      .get(`/api/v1/merchants/${account.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    const previous = list.body.data.find(
      (entry: { apiKeyId: string }) => entry.apiKeyId === testKeyId,
    );
    expect(previous.status).toBe('ROTATED');
  });

  it('supports live-environment keys', async () => {
    const response = await request(server)
      .post(`/api/v1/merchants/${account.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Live integration', environment: 'LIVE' })
      .expect(201);

    expect(response.body.secret).toMatch(/^np_live_/);

    await request(server)
      .get('/api/v1/merchant/me')
      .set('X-Api-Key', String(response.body.secret))
      .expect(200)
      .expect((res) => {
        expect(res.body.apiKey.environment).toBe('LIVE');
      });
  });

  it('requires a step-up token for key management', async () => {
    const { account: other, accessToken } = await registerAndLogin(app);

    const response = await request(server)
      .post(`/api/v1/merchants/${other.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Should not exist', environment: 'TEST' })
      .expect(403);

    expect(response.body.code).toBe('MFA_ENROLLMENT_REQUIRED');
  });

  it('validates the create payload', async () => {
    const response = await request(server)
      .post(`/api/v1/merchants/${account.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'x', environment: 'STAGING' })
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_ERROR');
  });

  it('enforces tenant isolation for key management', async () => {
    const { account: other, accessToken: otherToken } =
      await registerAndLogin(app);

    await request(server)
      .get(`/api/v1/merchants/${account.merchantId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(403);

    await request(server)
      .get(`/api/v1/merchants/${account.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(403);

    await request(server)
      .delete(
        `/api/v1/merchants/${account.merchantId}/api-keys/${rotatedKeyId}`,
      )
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(403);

    // The owner of that merchant can still read it.
    await request(server)
      .get(`/api/v1/merchants/${other.merchantId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
  });

  it('revokes a key and rejects it immediately', async () => {
    await request(server)
      .delete(
        `/api/v1/merchants/${account.merchantId}/api-keys/${rotatedKeyId}`,
      )
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(204);

    await request(server)
      .get('/api/v1/merchant/me')
      .set('X-Api-Key', rotatedKeySecret)
      .expect(401);

    const list = await request(server)
      .get(`/api/v1/merchants/${account.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    const revoked = list.body.data.find(
      (entry: { apiKeyId: string }) => entry.apiKeyId === rotatedKeyId,
    );
    expect(revoked.status).toBe('REVOKED');
  });

  it('returns 404 when rotating an unknown key', async () => {
    const response = await request(server)
      .post(
        `/api/v1/merchants/${account.merchantId}/api-keys/does-not-exist/rotate`,
      )
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(404);

    expect(response.body.code).toBe('NOT_FOUND');
  });
});
