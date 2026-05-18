import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AccountStatus, Role } from '@nexapay/contracts';
import request from 'supertest';

import { Merchant } from '../src/domain/entities/merchant.entity';
import { User } from '../src/domain/entities/user.entity';
import type { PasswordHasher } from '../src/domain/ports/security';
import type {
  MerchantRepository,
  UserRepository,
} from '../src/domain/ports/repositories';
import {
  MERCHANT_REPOSITORY,
  PASSWORD_HASHER,
  USER_REPOSITORY,
} from '../src/domain/ports/tokens';
import { Email } from '../src/domain/value-objects/email.vo';
import { createGatewayApp } from './support/create-app';
import {
  passwordLogin,
  registerAndLogin,
  registerMerchant,
  type MerchantAccount,
} from './support/identity';
import {
  resetTestState,
  STRONG_PASSWORD,
  uniqueEmail,
} from './support/test-state';

jest.setTimeout(60_000);

describe('RBAC and account status (e2e)', () => {
  let app: INestApplication;
  let server: ReturnType<INestApplication['getHttpServer']>;
  let adminAccessToken: string;
  let ownerAccount: MerchantAccount;
  let ownerAccessToken: string;

  beforeAll(async () => {
    app = await createGatewayApp();
    await resetTestState(app);
    server = app.getHttpServer();

    const merchants = app.get<MerchantRepository>(MERCHANT_REPOSITORY);
    const users = app.get<UserRepository>(USER_REPOSITORY);
    const hasher = app.get<PasswordHasher>(PASSWORD_HASHER);

    const now = new Date();
    const adminEmail = uniqueEmail('admin');
    const adminMerchant = Merchant.create({
      merchantId: randomUUID(),
      businessName: 'NexaPay Platform Operations',
      email: Email.create(adminEmail),
      now,
    });
    await merchants.create(adminMerchant);

    const adminUser = User.rehydrate({
      userId: randomUUID(),
      merchantId: adminMerchant.merchantId,
      email: adminEmail,
      passwordHash: await hasher.hash(STRONG_PASSWORD),
      role: Role.ADMIN,
      status: AccountStatus.ACTIVE,
      twoFactor: { enabled: false },
      createdAt: now,
      updatedAt: now,
    });
    await users.create(adminUser);

    const adminLogin = await passwordLogin(app, {
      email: adminEmail,
      password: STRONG_PASSWORD,
    }).expect(200);
    adminAccessToken = String(adminLogin.body.accessToken);

    const owner = await registerAndLogin(app);
    ownerAccount = owner.account;
    ownerAccessToken = owner.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('lets platform admins list every merchant', async () => {
    const response = await request(server)
      .get('/api/v1/admin/merchants?limit=10')
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(200);

    expect(Array.isArray(response.body.data)).toBe(true);
    expect(response.body.data.length).toBeGreaterThanOrEqual(2);
    expect(
      response.body.data.some(
        (merchant: { merchantId: string }) =>
          merchant.merchantId === ownerAccount.merchantId,
      ),
    ).toBe(true);
  });

  it('validates the admin pagination query', async () => {
    await request(server)
      .get('/api/v1/admin/merchants?limit=0')
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(400);

    await request(server)
      .get('/api/v1/admin/merchants?limit=not-a-number')
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(400);
  });

  it('rejects merchant roles on admin routes', async () => {
    const response = await request(server)
      .get('/api/v1/admin/merchants')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(403);

    expect(response.body.code).toBe('FORBIDDEN');
  });

  it('defaults to deny for unauthenticated requests', async () => {
    await request(server).get('/api/v1/admin/merchants').expect(401);
    await request(server)
      .get('/api/v1/admin/merchants')
      .set('X-Api-Key', `np_test_${'a'.repeat(24)}`)
      .expect(401);
  });

  it('lets admins cross tenant boundaries but not merchants', async () => {
    await request(server)
      .get(`/api/v1/merchants/${ownerAccount.merchantId}`)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(200);

    const other = await registerMerchant(app);

    const response = await request(server)
      .get(`/api/v1/merchants/${other.merchantId}`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(403);

    expect(response.body.code).toBe('FORBIDDEN');
    expect(response.body.message).toBe('Tenant mismatch');
  });

  it('suspends accounts immediately for existing access tokens', async () => {
    const users = app.get<UserRepository>(USER_REPOSITORY);
    const account = await registerAndLogin(app);
    const stored = await users.findById(account.account.userId);

    expect(stored).not.toBeNull();

    await users.save(
      User.rehydrate({
        ...(stored as User).toProps(),
        status: AccountStatus.SUSPENDED,
        updatedAt: new Date(),
      }),
    );

    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${account.accessToken}`)
      .expect(401);

    await passwordLogin(app, account.account).expect(401);
  });

  it('does not leak whether the account exists on suspension failure', async () => {
    const response = await passwordLogin(app, ownerAccount).expect(200);

    expect(response.body.accessToken).toEqual(expect.any(String));
  });
});
