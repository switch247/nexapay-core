import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureApp } from '@nexapay/common';
import {
  WEBHOOK_SIGNATURE_HEADER,
  verifyWebhookSignature,
  LedgerAccountType,
  type PaymentEventEnvelope,
} from '@nexapay/contracts';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

import {
  createLedgerTransportApp,
  type LedgerTransportApp,
} from '../../ledger-service/test/support/create-ledger-app';
import { resetLedgerState } from '../../ledger-service/test/support/ledger-state';
import { RestLedgerClient } from '../src/infrastructure/ledger/rest-ledger.client';
import { MockBankSoapModule } from '../../mock-bank-soap/src/mock-bank-soap.module';
import { BankWorkerModule } from '../src/bank-worker.module';
import { resetWorkerState } from './support/test-state';

jest.setTimeout(120_000);

const LEDGER_HTTP_PORT = 30_151;
const SETTLEMENT_ACCOUNT = '1000000001';
const MERCHANT_ACCOUNT = '1000000002';
const CLEARING_ACCOUNT = 'platform:clearing';
const PAYABLE_ACCOUNT = 'merchant:payable';
const FEES_ACCOUNT = 'platform:fees';
const BANK_ACCOUNT = 'platform:bank';

interface ReceivedWebhook {
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

interface WebhookReceiver {
  readonly url: string;
  readonly received: ReceivedWebhook[];
  setFail(fail: boolean): void;
  reset(): void;
  close(): Promise<void>;
}

async function startWebhookReceiver(): Promise<WebhookReceiver> {
  const received: ReceivedWebhook[] = [];
  let fail = false;

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      received.push({
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      res.writeHead(fail ? 500 : 200, { 'content-type': 'application/json' });
      res.end('{"received":true}');
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();

  if (address === null || typeof address === 'string') {
    throw new Error('Webhook receiver did not bind a TCP port');
  }

  return {
    url: `http://127.0.0.1:${address.port}/hooks`,
    received,
    setFail: (value: boolean) => {
      fail = value;
    },
    reset: () => {
      received.length = 0;
      fail = false;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

describe('settlement and webhooks (e2e)', () => {
  let ledger: LedgerTransportApp;
  let bankApp: NestExpressApplication;
  let worker: NestExpressApplication;
  let receiver: WebhookReceiver;
  let ledgerClient: RestLedgerClient;
  let sequence = 0;

  beforeAll(async () => {
    ledger = await createLedgerTransportApp({
      httpPort: LEDGER_HTTP_PORT,
      grpcPort: 50_152,
    });
    bankApp = await createApp(MockBankSoapModule);
    worker = await createApp(BankWorkerModule);
    receiver = await startWebhookReceiver();
    ledgerClient = new RestLedgerClient({
      baseUrl: ledger.httpBaseUrl,
      timeoutMs: 2_000,
    });
  });

  afterAll(async () => {
    await worker.close();
    await bankApp.close();
    await ledger.app.close();
    await receiver.close();
  });

  beforeEach(async () => {
    await resetWorkerState(worker);
    await resetLedgerState(ledger.app);
    await request(bankApp.getHttpServer())
      .post('/api/v1/mock-bank/reset')
      .expect(200);
    receiver.reset();
  });

  function workerRequest() {
    return request(worker.getHttpServer());
  }

  function unique(prefix: string): string {
    sequence += 1;
    return `${prefix}-${Date.now()}-${sequence}`;
  }

  function eventFor(
    merchantId: string,
    paymentId: string,
  ): PaymentEventEnvelope {
    const now = new Date().toISOString();

    return {
      eventId: `evt-${randomUUID()}`,
      type: 'payment.succeeded',
      occurredAt: now,
      data: {
        paymentId,
        merchantId,
        amount: '10000',
        currency: 'USD',
        fee: '300',
        net: '9700',
        ledgerTransactionId: `tx-${randomUUID()}`,
        createdAt: now,
      },
    };
  }

  async function seedPayment(merchantId: string): Promise<void> {
    await Promise.all([
      ledgerClient.ensureAccount({
        merchantId,
        accountId: CLEARING_ACCOUNT,
        currency: 'USD',
        type: LedgerAccountType.ASSET,
        name: 'Clearing',
        allowNegative: true,
      }),
      ledgerClient.ensureAccount({
        merchantId,
        accountId: PAYABLE_ACCOUNT,
        currency: 'USD',
        type: LedgerAccountType.LIABILITY,
        name: 'Merchant payable',
      }),
      ledgerClient.ensureAccount({
        merchantId,
        accountId: FEES_ACCOUNT,
        currency: 'USD',
        type: LedgerAccountType.REVENUE,
        name: 'Fee revenue',
      }),
    ]);

    await ledgerClient.postTransaction({
      merchantId,
      idempotencyKey: `seed_${merchantId}`,
      reference: 'Seed payment',
      currency: 'USD',
      entries: [
        {
          accountId: CLEARING_ACCOUNT,
          direction: 'DEBIT',
          amount: '10000',
          currency: 'USD',
        },
        {
          accountId: PAYABLE_ACCOUNT,
          direction: 'CREDIT',
          amount: '9700',
          currency: 'USD',
        },
        {
          accountId: FEES_ACCOUNT,
          direction: 'CREDIT',
          amount: '300',
          currency: 'USD',
        },
      ],
    });
  }

  async function registerMerchant(merchantId: string): Promise<string> {
    await workerRequest()
      .put(`/api/v1/worker/payout-accounts/${merchantId}`)
      .send({
        accountNumber: MERCHANT_ACCOUNT,
        accountName: 'Merchant One',
        currency: 'USD',
      })
      .expect(200);

    const created = await workerRequest()
      .post('/api/v1/worker/webhooks')
      .send({
        merchantId,
        url: receiver.url,
        description: 'Settlement notifications',
      })
      .expect(201);

    return String(created.body.secret);
  }

  async function bankBalance(accountNumber: string): Promise<string> {
    const response = await request(bankApp.getHttpServer())
      .get(`/api/v1/mock-bank/accounts/${accountNumber}`)
      .expect(200);

    return String(response.body.balance);
  }

  async function ledgerBalance(
    merchantId: string,
    accountId: string,
  ): Promise<string> {
    return ledgerClient.getBalance(merchantId, accountId, 'USD');
  }

  async function waitFor<T>(
    read: () => Promise<T | null>,
    timeoutMs = 5_000,
  ): Promise<T> {
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      const value = await read();

      if (value !== null) {
        return value;
      }

      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    throw new Error('Timed out waiting for the expected state');
  }

  it('settles a payment, posts the ledger entry and signs the webhook', async () => {
    const merchantId = unique('merchant');
    const paymentId = unique('payment');
    const event = eventFor(merchantId, paymentId);

    const secret = await registerMerchant(merchantId);
    await seedPayment(merchantId);

    const response = await workerRequest()
      .post('/api/v1/worker/payment-events')
      .send(event)
      .expect(200);

    expect(response.body).toMatchObject({
      duplicate: false,
      webhookDeliveries: 1,
      settlement: {
        paymentId,
        merchantId,
        amount: '9700',
        currency: 'USD',
        status: 'COMPLETED',
      },
    });
    expect(response.body.settlement.bankReference).toMatch(
      /^BNK-[0-9A-F]{12}$/,
    );

    expect(await ledgerBalance(merchantId, PAYABLE_ACCOUNT)).toBe('0');
    expect(await ledgerBalance(merchantId, BANK_ACCOUNT)).toBe('9700');
    expect(await ledgerBalance(merchantId, FEES_ACCOUNT)).toBe('300');
    expect(await ledgerBalance(merchantId, CLEARING_ACCOUNT)).toBe('-10000');

    expect(await bankBalance(SETTLEMENT_ACCOUNT)).toBe('99990300');
    expect(await bankBalance(MERCHANT_ACCOUNT)).toBe('509700');

    const delivered = await waitFor(async () => {
      const match = receiver.received.find((item) =>
        item.body.includes(event.eventId),
      );
      return match ?? null;
    });

    expect(JSON.parse(delivered.body)).toEqual(event);

    const signatureHeader = delivered.headers[WEBHOOK_SIGNATURE_HEADER];
    expect(
      verifyWebhookSignature({
        secret,
        header:
          typeof signatureHeader === 'string' ? signatureHeader : undefined,
        body: delivered.body,
      }),
    ).toBe(true);

    const settlement = await workerRequest()
      .get(`/api/v1/worker/settlements/${merchantId}/${paymentId}`)
      .expect(200);
    expect(settlement.body.status).toBe('COMPLETED');

    const deliveries = await workerRequest()
      .get('/api/v1/worker/webhook-deliveries')
      .query({ merchantId })
      .expect(200);
    expect(deliveries.body).toHaveLength(1);
    expect(deliveries.body[0]).toMatchObject({
      eventId: event.eventId,
      status: 'SUCCEEDED',
      attempts: 1,
    });

    const replay = await workerRequest()
      .post('/api/v1/worker/payment-events')
      .send(event)
      .expect(200);

    expect(replay.body).toMatchObject({
      duplicate: true,
      webhookDeliveries: 0,
    });
    expect(await bankBalance(SETTLEMENT_ACCOUNT)).toBe('99990300');
    expect(receiver.received).toHaveLength(1);
  });

  it('retries a failing endpoint, dead-letters it and replays on demand', async () => {
    const merchantId = unique('merchant');
    const paymentId = unique('payment');
    const event = eventFor(merchantId, paymentId);

    await registerMerchant(merchantId);
    await seedPayment(merchantId);
    receiver.setFail(true);

    await workerRequest()
      .post('/api/v1/worker/payment-events')
      .send(event)
      .expect(200);

    const dead = await waitFor(async () => {
      const response = await workerRequest()
        .get('/api/v1/worker/webhook-deliveries')
        .query({ merchantId })
        .expect(200);
      const match = (response.body as Array<Record<string, unknown>>).find(
        (item) => item['eventId'] === event.eventId,
      );

      return match?.['status'] === 'DEAD_LETTER'
        ? (match as {
            deliveryId: string;
            attempts: number;
            lastStatusCode: number;
          })
        : null;
    });

    expect(dead.attempts).toBe(2);
    expect(dead.lastStatusCode).toBe(500);

    receiver.setFail(false);

    await workerRequest()
      .post(
        `/api/v1/worker/webhook-deliveries/${merchantId}/${dead.deliveryId}/replay`,
      )
      .expect(200);

    await waitFor(async () => {
      const match = receiver.received.find((item) =>
        item.body.includes(event.eventId),
      );
      return match ?? null;
    });

    const succeeded = await waitFor(async () => {
      const response = await workerRequest()
        .get('/api/v1/worker/webhook-deliveries')
        .query({ merchantId })
        .expect(200);
      const match = (response.body as Array<Record<string, unknown>>).find(
        (item) => item['deliveryId'] === dead.deliveryId,
      );

      return match?.['status'] === 'SUCCEEDED'
        ? (match as { attempts: number })
        : null;
    });

    expect(succeeded.attempts).toBe(1);
  });

  it('rejects a malformed event and a merchant without a payout account', async () => {
    const merchantId = unique('merchant');
    const paymentId = unique('payment');
    const event = eventFor(merchantId, paymentId);

    const invalid = await workerRequest()
      .post('/api/v1/worker/payment-events')
      .send({
        ...event,
        data: { ...event.data, amount: '9999' },
      })
      .expect(400);
    expect(invalid.body.code).toBe('EVENT_INVALID');

    const noPayout = await workerRequest()
      .post('/api/v1/worker/payment-events')
      .send(event)
      .expect(422);
    expect(noPayout.body.code).toBe('SETTLEMENT_REJECTED');

    const settlement = await workerRequest()
      .get(`/api/v1/worker/settlements/${merchantId}/${paymentId}`)
      .expect(200);
    expect(settlement.body).toMatchObject({
      status: 'DEAD_LETTER',
      failureCode: 'NO_PAYOUT_ACCOUNT',
    });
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
