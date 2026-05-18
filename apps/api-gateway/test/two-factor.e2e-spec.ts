import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import type { TotpService } from '../src/domain/ports/security';
import { TOTP_SERVICE } from '../src/domain/ports/tokens';
import { createGatewayApp } from './support/create-app';
import {
  passwordLogin,
  registerMerchant,
  type MerchantAccount,
} from './support/identity';
import {
  extractCookie,
  resetTestState,
  uniqueEmail,
} from './support/test-state';

jest.setTimeout(60_000);

describe('two-factor authentication (e2e)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let totp: TotpService;
  let account: MerchantAccount;
  let secret: string;
  let passwordAccessToken: string;
  let stepUpAccessToken: string;
  let lastUsedCode: string;

  beforeAll(async () => {
    app = await createGatewayApp();
    await resetTestState(app);
    server = app.getHttpServer();
    totp = app.get<TotpService>(TOTP_SERVICE);
    account = await registerMerchant(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('stages, verifies and enables a TOTP factor', async () => {
    const login = await passwordLogin(app, account).expect(200);
    passwordAccessToken = String(login.body.accessToken);

    const setup = await request(server)
      .post('/api/v1/auth/2fa/setup')
      .set('Authorization', `Bearer ${passwordAccessToken}`)
      .expect(200);

    secret = String(setup.body.secret);
    expect(secret.length).toBeGreaterThan(10);
    expect(setup.body.otpauthUrl).toContain('otpauth://totp/');

    await request(server)
      .post('/api/v1/auth/2fa/confirm')
      .set('Authorization', `Bearer ${passwordAccessToken}`)
      .send({ code: wrongCodeFor(totp, secret) })
      .expect(401);

    await request(server)
      .post('/api/v1/auth/2fa/confirm')
      .set('Authorization', `Bearer ${passwordAccessToken}`)
      .send({ code: totp.generateCode(secret) })
      .expect(204);

    const me = await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${passwordAccessToken}`)
      .expect(200);

    expect(me.body.user.twoFactorEnabled).toBe(true);
  });

  it('refuses to start setup twice', async () => {
    const response = await request(server)
      .post('/api/v1/auth/2fa/setup')
      .set('Authorization', `Bearer ${passwordAccessToken}`)
      .expect(409);

    expect(response.body.code).toBe('CONFLICT');
  });

  it('returns an MFA challenge instead of a session on login', async () => {
    const response = await passwordLogin(app, account).expect(200);

    expect(response.body.mfaRequired).toBe(true);
    expect(response.body.challengeToken).toEqual(expect.any(String));
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('burns the challenge after a failed verification', async () => {
    const challenge = await passwordLogin(app, account).expect(200);
    const challengeToken = String(challenge.body.challengeToken);

    await request(server)
      .post('/api/v1/auth/2fa/verify')
      .send({ challengeToken, code: wrongCodeFor(totp, secret) })
      .expect(401);

    const replay = await request(server)
      .post('/api/v1/auth/2fa/verify')
      .send({ challengeToken, code: totp.generateCode(secret) })
      .expect(401);

    expect(replay.body.message).toMatch(/already used/i);
  });

  it('completes MFA login and issues a step-up session', async () => {
    const challenge = await passwordLogin(app, account).expect(200);
    const code = totp.generateCode(secret);

    const verified = await request(server)
      .post('/api/v1/auth/2fa/verify')
      .send({ challengeToken: String(challenge.body.challengeToken), code })
      .expect(200);

    stepUpAccessToken = String(verified.body.accessToken);
    lastUsedCode = code;

    expect(verified.body.user.twoFactorEnabled).toBe(true);
    expect(
      extractCookie(verified.headers['set-cookie'], 'nexapay_rt'),
    ).toBeDefined();

    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${stepUpAccessToken}`)
      .expect(200);
  });

  it('rejects reuse of a TOTP code across challenges', async () => {
    const challenge = await passwordLogin(app, account).expect(200);

    const replay = await request(server)
      .post('/api/v1/auth/2fa/verify')
      .send({
        challengeToken: String(challenge.body.challengeToken),
        code: lastUsedCode,
      })
      .expect(401);

    expect(replay.body.message).toMatch(/already used/i);
  });

  it('disables 2FA with password and a fresh code', async () => {
    await request(server)
      .post('/api/v1/auth/2fa/disable')
      .set('Authorization', `Bearer ${stepUpAccessToken}`)
      .send({
        password: account.password,
        code: totp.generateCode(secret),
      })
      .expect(204);

    const login = await passwordLogin(app, account).expect(200);

    expect(login.body.mfaRequired).toBeUndefined();
    expect(login.body.accessToken).toEqual(expect.any(String));
    expect(login.body.user.twoFactorEnabled).toBe(false);
  });

  it('requires a code during setup for a distinct account', async () => {
    const second = await registerMerchant(app, uniqueEmail('second'));
    const login = await passwordLogin(app, second).expect(200);
    const accessToken = String(login.body.accessToken);

    const setup = await request(server)
      .post('/api/v1/auth/2fa/setup')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    const secondSecret = String(setup.body.secret);

    await request(server)
      .post('/api/v1/auth/2fa/confirm')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ code: wrongCodeFor(totp, secondSecret) })
      .expect(401);
  });
});

function wrongCodeFor(totp: TotpService, secret: string): string {
  return totp.generateCode(secret) === '000000' ? '000001' : '000000';
}
