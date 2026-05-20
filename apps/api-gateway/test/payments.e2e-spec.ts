import type { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import request from 'supertest';

import type { TotpService } from '../src/domain/ports/security';
import { TOTP_SERVICE } from '../src/domain/ports/tokens';
import {
  createLedgerTransportApp,
  type LedgerTransportApp,
} from '../../ledger-service/test/support/create-ledger-app';
import { resetLedgerState } from '../../ledger-service/test/support/ledger-state';
import { createGatewayApp } from './support/create-app';
import {
  enrollTwoFactor,
  loginWithTotp,
  passwordLogin,
  registerMerchant,
  type MerchantAccount,
} from './support/identity';
import { resetTestState } from './support/test-state';

jest.setTimeout(120_000);

/** Pinned in `setup-env.ts` so the gateway's ConfigModule sees it at import. */
const GRPC_PORT = 50_151;

interface MerchantFixture {
  readonly account: MerchantAccount;
  readonly accessToken: string;
  readonly apiKey: string;
}

describe('payments (e2e)', () => {
  let gateway: INestApplication;
  let ledgerApp: LedgerTransportApp;
  let merchantA: MerchantFixture;
  let merchantB: MerchantFixture;
  let paymentId: string;
  let ledgerTransactionId: string;

  beforeAll(async () => {
    ledgerApp = await createLedgerTransportApp({ grpcPort: GRPC_PORT });
    gateway = await createGatewayApp();
    await resetTestState(gateway);
    await resetLedgerState(ledgerApp.app);

    const totp = gateway.get<TotpService>(TOTP_SERVICE);
    merchantA = await createMerchantFixture(gateway, totp, 'merchant-a');
    merchantB = await createMerchantFixture(gateway, totp, 'merchant-b');
  });

  afterAll(async () => {
    await gateway.close();
    await ledgerApp.app.close();
  });

  async function createMerchantFixture(
    app: INestApplication,
    totp: TotpService,
    label: string,
  ): Promise<MerchantFixture> {
    const account = await registerMerchant(
      app,
      `${label}-${Date.now()}@example.test`,
    );
    const session = await passwordLogin(app, account).expect(200);
    const secret = await enrollTwoFactor(
      app,
      String(session.body.accessToken),
      totp,
    );
    const stepUp = await loginWithTotp(app, account, secret, totp);

    const created = await request(app.getHttpServer())
      .post(`/api/v1/merchants/${account.merchantId}/api-keys`)
      .set('Authorization', `Bearer ${stepUp.accessToken}`)
      .send({ name: `${label} integration`, environment: 'TEST' })
      .expect(201);

    return {
      account,
      accessToken: stepUp.accessToken,
      apiKey: String(created.body.secret),
    };
  }

  function createPayment(
    merchant: MerchantFixture,
    key: string,
    body: Record<string, unknown>,
  ) {
    return request(gateway.getHttpServer())
      .post('/api/v1/payments')
      .set('X-Api-Key', merchant.apiKey)
      .set('Idempotency-Key', key)
      .send(body);
  }

  async function ledgerBalance(
    merchantId: string,
    accountId: string,
  ): Promise<string> {
    const response = await request(ledgerApp.app.getHttpServer())
      .get(
        `/api/v1/ledger/accounts/${merchantId}/${encodeURIComponent(
          accountId,
        )}/balance`,
      )
      .query({ currency: 'USD' })
      .expect(200);

    return String(response.body.balance);
  }

  it('creates a payment, prices it and posts a balanced journal', async () => {
    const response = await createPayment(merchantA, 'pay-e2e-0001', {
      amount: '10000',
      currency: 'USD',
      description: 'Order 1001',
      customerReference: 'customer-42',
      metadata: { order: '1001' },
    }).expect(201);

    paymentId = String(response.body.paymentId);
    ledgerTransactionId = String(response.body.ledgerTransactionId);

    // 2.90% of 10000 = 290, plus 30 fixed = 320.
    expect(response.body).toMatchObject({
      merchantId: merchantA.account.merchantId,
      status: 'SUCCEEDED',
      amount: '10000',
      fee: '320',
      net: '9680',
      currency: 'USD',
      replayed: false,
      description: 'Order 1001',
      customerReference: 'customer-42',
    });
    expect(paymentId).toHaveLength(36);
    expect(ledgerTransactionId).toHaveLength(36);

    expect(
      await ledgerBalance(merchantA.account.merchantId, 'platform:clearing'),
    ).toBe('-10000');
    expect(
      await ledgerBalance(merchantA.account.merchantId, 'merchant:payable'),
    ).toBe('9680');
    expect(
      await ledgerBalance(merchantA.account.merchantId, 'platform:fees'),
    ).toBe('320');

    const connection = gateway.get<Connection>(getConnectionToken());
    const event = await connection.collection('outbox_events').findOne({
      aggregateId: paymentId,
    });

    expect(event).toMatchObject({
      type: 'payment.succeeded',
      merchantId: merchantA.account.merchantId,
      payload: {
        paymentId,
        amount: '10000',
        fee: '320',
        net: '9680',
        ledgerTransactionId,
      },
    });
    // The no-op publisher marks delivery in tests; with Kafka enabled the row
    // would stay pending until the relay confirms the broker ack.
    expect(event?.publishedAt).toBeInstanceOf(Date);
  });

  it('replays the same request without moving money again', async () => {
    const response = await createPayment(merchantA, 'pay-e2e-0001', {
      amount: '10000',
      currency: 'USD',
      description: 'Order 1001',
      customerReference: 'customer-42',
      metadata: { order: '1001' },
    }).expect(200);

    expect(response.body.paymentId).toBe(paymentId);
    expect(response.body.replayed).toBe(true);
    expect(
      await ledgerBalance(merchantA.account.merchantId, 'merchant:payable'),
    ).toBe('9680');
  });

  it('rejects the same key with a different payload', async () => {
    const response = await createPayment(merchantA, 'pay-e2e-0001', {
      amount: '20000',
      currency: 'USD',
    }).expect(409);

    expect(response.body.code).toBe('CONFLICT');
    expect(
      await ledgerBalance(merchantA.account.merchantId, 'platform:clearing'),
    ).toBe('-10000');
  });

  it('requires a well-formed Idempotency-Key', async () => {
    const missing = await request(gateway.getHttpServer())
      .post('/api/v1/payments')
      .set('X-Api-Key', merchantA.apiKey)
      .send({ amount: '1000', currency: 'USD' })
      .expect(400);
    expect(missing.body.code).toBe('VALIDATION_ERROR');

    await createPayment(merchantA, 'short', {
      amount: '1000',
      currency: 'USD',
    }).expect(400);
  });

  it('rejects floats, lowercase currencies and zero amounts', async () => {
    await createPayment(merchantA, 'pay-e2e-float', {
      amount: '10.50',
      currency: 'USD',
    }).expect(400);

    await createPayment(merchantA, 'pay-e2e-currency', {
      amount: '1000',
      currency: 'usd',
    }).expect(400);

    await createPayment(merchantA, 'pay-e2e-zero', {
      amount: '0',
      currency: 'USD',
    }).expect(400);
  });

  it('refuses an amount that cannot cover the platform fee', async () => {
    await createPayment(merchantA, 'pay-e2e-fee', {
      amount: '30',
      currency: 'USD',
    }).expect(400);

    expect(
      await ledgerBalance(merchantA.account.merchantId, 'platform:clearing'),
    ).toBe('-10000');
  });

  it('returns one payment to its owner and hides it from other tenants', async () => {
    const own = await request(gateway.getHttpServer())
      .get(`/api/v1/payments/${paymentId}`)
      .set('X-Api-Key', merchantA.apiKey)
      .expect(200);

    expect(own.body).toMatchObject({
      paymentId,
      amount: '10000',
      status: 'SUCCEEDED',
    });

    await request(gateway.getHttpServer())
      .get(`/api/v1/payments/${paymentId}`)
      .set('X-Api-Key', merchantB.apiKey)
      .expect(404);

    const foreignList = await request(gateway.getHttpServer())
      .get('/api/v1/payments')
      .set('X-Api-Key', merchantB.apiKey)
      .expect(200);

    expect(foreignList.body.data).toHaveLength(0);
  });

  it('scopes idempotency keys per merchant', async () => {
    const response = await createPayment(merchantB, 'pay-e2e-0001', {
      amount: '10000',
      currency: 'USD',
    }).expect(201);

    expect(response.body.paymentId).not.toBe(paymentId);
    expect(response.body.replayed).toBe(false);
    expect(
      await ledgerBalance(merchantB.account.merchantId, 'merchant:payable'),
    ).toBe('9680');
    // Tenant A's balances are untouched by tenant B's posting.
    expect(
      await ledgerBalance(merchantA.account.merchantId, 'merchant:payable'),
    ).toBe('9680');
  });

  it('lists payments for the authenticated merchant', async () => {
    const response = await request(gateway.getHttpServer())
      .get('/api/v1/payments')
      .query({ limit: 10 })
      .set('X-Api-Key', merchantA.apiKey)
      .expect(200);

    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject({
      paymentId,
      amount: '10000',
      fee: '320',
      net: '9680',
    });
  });

  it('rejects a missing API key', async () => {
    await request(gateway.getHttpServer())
      .post('/api/v1/payments')
      .set('Idempotency-Key', 'pay-e2e-anon')
      .send({ amount: '1000', currency: 'USD' })
      .expect(401);
  });
});
