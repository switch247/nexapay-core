import type { Server } from 'node:http';
import request from 'supertest';

import type { TotpService } from '../../src/domain/ports/security';
import { extractCookie, STRONG_PASSWORD, uniqueEmail } from './test-state';

export const BUSINESS_NAME = 'Acme Payment Systems';

export interface MerchantAccount {
  readonly merchantId: string;
  readonly userId: string;
  readonly email: string;
  readonly password: string;
}

interface HttpServer {
  getHttpServer(): Server;
}

export async function registerMerchant(
  app: HttpServer,
  email: string = uniqueEmail('owner'),
  password: string = STRONG_PASSWORD,
): Promise<MerchantAccount> {
  const response = await request(app.getHttpServer())
    .post('/api/v1/auth/register')
    .send({ businessName: BUSINESS_NAME, email, password })
    .expect(201);

  return {
    merchantId: String(response.body.merchantId),
    userId: String(response.body.userId),
    email,
    password,
  };
}

export function passwordLogin(
  app: HttpServer,
  account: Pick<MerchantAccount, 'email' | 'password'>,
) {
  return request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email: account.email, password: account.password });
}

/** Registers, logs in and returns the access token and refresh cookie. */
export async function registerAndLogin(app: HttpServer): Promise<{
  account: MerchantAccount;
  accessToken: string;
  refreshCookie: string | undefined;
}> {
  const account = await registerMerchant(app);
  const login = await passwordLogin(app, account).expect(200);

  return {
    account,
    accessToken: String(login.body.accessToken),
    refreshCookie: extractCookie(login.headers['set-cookie'], 'nexapay_rt'),
  };
}

export async function enrollTwoFactor(
  app: HttpServer,
  accessToken: string,
  totp: TotpService,
): Promise<string> {
  const setup = await request(app.getHttpServer())
    .post('/api/v1/auth/2fa/setup')
    .set('Authorization', `Bearer ${accessToken}`)
    .expect(200);

  const secret = String(setup.body.secret);
  const code = totp.generateCode(secret);

  await request(app.getHttpServer())
    .post('/api/v1/auth/2fa/confirm')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ code })
    .expect(204);

  return secret;
}

/**
 * Completes a password + TOTP login. Returned tokens carry `amr: [pwd, totp]`
 * and a fresh step-up timestamp, which sensitive endpoints require.
 */
export async function loginWithTotp(
  app: HttpServer,
  account: Pick<MerchantAccount, 'email' | 'password'>,
  secret: string,
  totp: TotpService,
): Promise<{ accessToken: string; refreshCookie: string | undefined }> {
  const login = await passwordLogin(app, account).expect(200);
  const challengeToken = String(login.body.challengeToken);
  const code = totp.generateCode(secret);

  const verified = await request(app.getHttpServer())
    .post('/api/v1/auth/2fa/verify')
    .send({ challengeToken, code })
    .expect(200);

  return {
    accessToken: String(verified.body.accessToken),
    refreshCookie: extractCookie(verified.headers['set-cookie'], 'nexapay_rt'),
  };
}
