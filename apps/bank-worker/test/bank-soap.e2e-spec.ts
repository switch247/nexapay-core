import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureApp } from '@nexapay/common';
import request from 'supertest';

import { MockBankSoapModule } from '../../mock-bank-soap/src/mock-bank-soap.module';
import { BankWorkerModule } from '../src/bank-worker.module';

jest.setTimeout(60_000);

const TRANSFER = {
  transferId: 'e2e-worker-0001',
  debitAccount: '1000000001',
  creditAccount: '1000000002',
  amount: '25000',
  currency: 'USD',
  reference: 'Settlement payout',
} as const;

describe('bank worker SOAP adapter (e2e)', () => {
  let bankApp: NestExpressApplication;
  let workerApp: NestExpressApplication;

  beforeAll(async () => {
    bankApp = await createApp(MockBankSoapModule);
    workerApp = await createApp(BankWorkerModule);
  });

  afterAll(async () => {
    await workerApp.close();
    await bankApp.close();
  });

  beforeEach(async () => {
    await request(bankApp.getHttpServer())
      .post('/api/v1/mock-bank/reset')
      .expect(200);
  });

  function worker() {
    return request(workerApp.getHttpServer());
  }

  function bank() {
    return request(bankApp.getHttpServer());
  }

  async function configureChaos(
    mode: string,
    latencyMs?: number,
  ): Promise<void> {
    await bank()
      .put('/api/v1/mock-bank/chaos')
      .send({ mode, ...(latencyMs === undefined ? {} : { latencyMs }) })
      .expect(200);
  }

  async function bankBalance(accountNumber: string): Promise<string> {
    const response = await bank()
      .get(`/api/v1/mock-bank/accounts/${accountNumber}`)
      .expect(200);

    return String(response.body.balance);
  }

  it('returns a bank account through the provider-neutral API', async () => {
    const response = await worker()
      .get('/api/v1/bank/accounts/1000000001')
      .expect(200);

    expect(response.body).toMatchObject({
      accountNumber: '1000000001',
      accountName: 'NexaPay Settlement',
      currency: 'USD',
      balance: '100000000',
      status: 'ACTIVE',
    });
  });

  it('submits a transfer and reads it back', async () => {
    const created = await worker()
      .post('/api/v1/bank/transfers')
      .send({ ...TRANSFER })
      .expect(201);

    expect(created.body).toMatchObject({
      transferId: TRANSFER.transferId,
      status: 'COMPLETED',
      amount: '25000',
      currency: 'USD',
      replayed: false,
    });
    expect(created.body.bankReference).toMatch(/^BNK-[0-9A-F]{12}$/);

    const fetched = await worker()
      .get(`/api/v1/bank/transfers/${TRANSFER.transferId}`)
      .expect(200);

    expect(fetched.body).toMatchObject({
      transferId: TRANSFER.transferId,
      bankReference: created.body.bankReference,
      status: 'COMPLETED',
    });

    expect(await bankBalance('1000000001')).toBe('99975000');
    expect(await bankBalance('1000000002')).toBe('525000');
  });

  it('replays an identical transfer without moving money twice', async () => {
    const first = await worker()
      .post('/api/v1/bank/transfers')
      .send({ ...TRANSFER })
      .expect(201);

    const replay = await worker()
      .post('/api/v1/bank/transfers')
      .send({ ...TRANSFER })
      .expect(201);

    expect(replay.body.replayed).toBe(true);
    expect(replay.body.bankReference).toBe(first.body.bankReference);
    expect(await bankBalance('1000000001')).toBe('99975000');
  });

  it('rejects a reused transferId with a different payload', async () => {
    await worker()
      .post('/api/v1/bank/transfers')
      .send({ ...TRANSFER })
      .expect(201);

    const response = await worker()
      .post('/api/v1/bank/transfers')
      .send({ ...TRANSFER, amount: '25001' })
      .expect(409);

    expect(response.body.code).toBe('DUPLICATE_REFERENCE');
    expect(await bankBalance('1000000001')).toBe('99975000');
  });

  it('maps insufficient funds to 422', async () => {
    const response = await worker()
      .post('/api/v1/bank/transfers')
      .send({
        ...TRANSFER,
        transferId: 'e2e-worker-poor',
        debitAccount: '1000000002',
        creditAccount: '1000000001',
        amount: '500001',
      })
      .expect(422);

    expect(response.body.code).toBe('INSUFFICIENT_FUNDS');
    expect(await bankBalance('1000000002')).toBe('500000');
  });

  it('maps an unknown account to 404 and a blocked one to 409', async () => {
    const missing = await worker()
      .get('/api/v1/bank/accounts/9999999999')
      .expect(404);
    expect(missing.body.code).toBe('INVALID_ACCOUNT');

    const blocked = await worker()
      .post('/api/v1/bank/transfers')
      .send({
        ...TRANSFER,
        transferId: 'e2e-worker-blocked',
        debitAccount: '1000000003',
      })
      .expect(409);
    expect(blocked.body.code).toBe('ACCOUNT_BLOCKED');
  });

  it('maps a currency mismatch to 409', async () => {
    const response = await worker()
      .post('/api/v1/bank/transfers')
      .send({ ...TRANSFER, transferId: 'e2e-worker-eur', currency: 'EUR' })
      .expect(409);

    expect(response.body.code).toBe('CURRENCY_MISMATCH');
  });

  it('validates the request before reaching the bank', async () => {
    const response = await worker()
      .post('/api/v1/bank/transfers')
      .send({ ...TRANSFER, amount: '10.50' })
      .expect(400);

    expect(response.body.code).toBe('INVALID_REQUEST');

    await worker().get('/api/v1/bank/accounts/not-a-number').expect(400);
    await worker().get('/api/v1/bank/transfers/short').expect(400);
  });

  it('maps an injected SOAP fault to 502 and marks it retryable', async () => {
    await configureChaos('fault');

    const response = await worker()
      .get('/api/v1/bank/accounts/1000000001')
      .expect(502);

    expect(response.body.code).toBe('UPSTREAM_FAULT');
    expect(response.headers['retry-after']).toBe('1');
  });

  it('maps malformed XML to 502', async () => {
    await configureChaos('malformed');

    const response = await worker()
      .get('/api/v1/bank/accounts/1000000001')
      .expect(502);

    expect(response.body.code).toBe('MALFORMED_RESPONSE');
  });

  it('maps an expired bank deadline to 503', async () => {
    await configureChaos('timeout');

    const response = await worker()
      .get('/api/v1/bank/accounts/1000000001')
      .expect(503);

    expect(response.body.code).toBe('TIMEOUT');
  });

  it('returns the bank answer after injected latency', async () => {
    await configureChaos('latency', 120);

    const startedAt = Date.now();
    const response = await worker()
      .get('/api/v1/bank/accounts/1000000001')
      .expect(200);

    expect(response.body.accountNumber).toBe('1000000001');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(110);
  });
});

async function createApp(
  module: Type<unknown>,
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [module],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureApp(app);
  await app.init();

  return app;
}
