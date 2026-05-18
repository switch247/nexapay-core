import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import {
  BUSINESS_NAME,
  passwordLogin,
  registerMerchant,
  type MerchantAccount,
} from './support/identity';
import { createGatewayApp } from './support/create-app';
import {
  extractCookie,
  resetTestState,
  STRONG_PASSWORD,
  uniqueEmail,
} from './support/test-state';

jest.setTimeout(60_000);

describe('auth and sessions (e2e)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let account: MerchantAccount;

  beforeAll(async () => {
    app = await createGatewayApp();
    await resetTestState(app);
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it('registers a merchant owner', async () => {
    account = await registerMerchant(app);

    const response = await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${await loginAccessToken(app, account)}`)
      .expect(200);

    expect(response.body.user).toMatchObject({
      email: account.email,
      role: 'MERCHANT_OWNER',
      twoFactorEnabled: false,
    });
    expect(response.body.merchant).toMatchObject({
      merchantId: account.merchantId,
      businessName: BUSINESS_NAME,
      status: 'ACTIVE',
    });
  });

  it('rejects duplicate registration', async () => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        businessName: BUSINESS_NAME,
        email: account.email,
        password: STRONG_PASSWORD,
      })
      .expect(409);

    expect(response.body.code).toBe('CONFLICT');
  });

  it('rejects invalid registration payloads with field details', async () => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        businessName: 'X',
        email: 'not-an-email',
        password: 'short',
        role: 'ADMIN',
      })
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(response.body.message)).toBe(true);
    expect(response.body.message.length).toBeGreaterThan(0);
  });

  it('rejects a wrong password with a generic error', async () => {
    const response = await request(server)
      .post('/api/v1/auth/login')
      .send({ email: account.email, password: 'Wr0ng-Passw0rd!' })
      .expect(401);

    expect(response.body.code).toBe('UNAUTHORIZED');
    expect(response.body.message).toBe('Invalid credentials');
  });

  it('rejects unknown accounts with the same generic error', async () => {
    const response = await request(server)
      .post('/api/v1/auth/login')
      .send({ email: uniqueEmail('ghost'), password: STRONG_PASSWORD })
      .expect(401);

    expect(response.body.message).toBe('Invalid credentials');
  });

  it('logs in and sets an HttpOnly, strict, path-scoped refresh cookie', async () => {
    const response = await passwordLogin(app, account).expect(200);

    expect(response.body.tokenType).toBe('Bearer');
    expect(response.body.expiresIn).toBeGreaterThan(0);
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.user.email).toBe(account.email);

    const setCookie = response.headers['set-cookie'] as unknown as string[];
    const refreshCookie = setCookie.find((entry) =>
      entry.startsWith('nexapay_rt='),
    );

    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('SameSite=Strict');
    expect(refreshCookie).toContain('Path=/api/v1/auth');
  });

  it('requires a bearer token for protected routes', async () => {
    const response = await request(server).get('/api/v1/auth/me').expect(401);

    expect(response.body.code).toBe('UNAUTHORIZED');
  });

  it('rejects an invalid bearer token', async () => {
    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not.a.jwt')
      .expect(401);
  });

  it('rotates the refresh token and revokes the family on reuse', async () => {
    const login = await passwordLogin(app, account).expect(200);
    const firstCookie = extractCookie(
      login.headers['set-cookie'],
      'nexapay_rt',
    );
    const firstAccessToken = String(login.body.accessToken);

    expect(firstCookie).toBeDefined();

    const rotated = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie as string)
      .expect(200);

    const secondCookie = extractCookie(
      rotated.headers['set-cookie'],
      'nexapay_rt',
    );

    expect(secondCookie).toBeDefined();
    expect(secondCookie).not.toBe(firstCookie);

    // Replaying the consumed token is treated as theft: the whole family dies.
    const reuse = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie as string)
      .expect(401);

    expect(reuse.body.code).toBe('UNAUTHORIZED');

    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', secondCookie as string)
      .expect(401);

    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${firstAccessToken}`)
      .expect(401);

    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${String(rotated.body.accessToken)}`)
      .expect(401);
  });

  it('rejects refresh without a cookie', async () => {
    const response = await request(server)
      .post('/api/v1/auth/refresh')
      .expect(401);

    expect(response.body.message).toBe('Missing refresh token');
  });

  it('logout revokes the access token immediately and clears the cookie', async () => {
    const login = await passwordLogin(app, account).expect(200);
    const cookie = extractCookie(login.headers['set-cookie'], 'nexapay_rt');
    const accessToken = String(login.body.accessToken);

    const logout = await request(server)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie as string)
      .expect(204);

    expect(
      (logout.headers['set-cookie'] as unknown as string[]).join(';'),
    ).toContain('nexapay_rt=');

    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);

    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie as string)
      .expect(401);
  });

  it('is idempotent when logging out without a session', async () => {
    await request(server).post('/api/v1/auth/logout').expect(204);
  });
});

async function loginAccessToken(
  app: INestApplication,
  account: MerchantAccount,
): Promise<string> {
  const response = await passwordLogin(app, account).expect(200);
  return String(response.body.accessToken);
}
