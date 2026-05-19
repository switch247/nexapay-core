import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { Test } from 'supertest';
import type { Response as SupertestResponse } from 'superagent';

import { LedgerAccountType } from '@nexapay/contracts';

import { createLedgerApp } from './support/create-ledger-app';
import {
  MERCHANT_A,
  MERCHANT_B,
  resetLedgerState,
  uniqueKey,
} from './support/ledger-state';

jest.setTimeout(60_000);

type Server = ReturnType<NestExpressApplication['getHttpServer']>;

describe('ledger-service (e2e)', () => {
  let app: NestExpressApplication;
  let server: Server;

  beforeAll(async () => {
    app = await createLedgerApp();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetLedgerState(app);
    await seedAccounts(server, MERCHANT_A);
  });

  function createAccount(body: Record<string, unknown>): Test {
    return request(server).post('/api/v1/ledger/accounts').send(body);
  }

  async function seedAccounts(
    target: Server,
    merchantId: string,
  ): Promise<void> {
    const accounts = [
      {
        merchantId,
        accountId: 'platform:funding',
        currency: 'USD',
        type: LedgerAccountType.ASSET,
        name: 'Funding source',
        allowNegative: true,
      },
      {
        merchantId,
        accountId: 'merchant:payable',
        currency: 'USD',
        type: LedgerAccountType.LIABILITY,
        name: 'Merchant payable',
        allowNegative: false,
      },
      {
        merchantId,
        accountId: 'platform:clearing',
        currency: 'USD',
        type: LedgerAccountType.ASSET,
        name: 'Card clearing',
        allowNegative: true,
      },
      {
        merchantId,
        accountId: 'platform:fees',
        currency: 'USD',
        type: LedgerAccountType.REVENUE,
        name: 'Fee revenue',
        allowNegative: false,
      },
    ];

    for (const account of accounts) {
      await request(target)
        .post('/api/v1/ledger/accounts')
        .send(account)
        .expect(201);
    }
  }

  function postTransaction(
    merchantId: string,
    entries: readonly Record<string, string>[],
    overrides: Record<string, unknown> = {},
  ): request.Test {
    return request(server)
      .post('/api/v1/ledger/transactions')
      .send({
        merchantId,
        idempotencyKey: uniqueKey('tx'),
        reference: 'Ledger e2e',
        currency: 'USD',
        entries,
        ...overrides,
      });
  }

  async function fundPayable(
    merchantId: string,
    amount = '100000',
  ): Promise<SupertestResponse> {
    return postTransaction(
      merchantId,
      [
        {
          accountId: 'platform:funding',
          direction: 'DEBIT',
          amount,
          currency: 'USD',
        },
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT',
          amount,
          currency: 'USD',
        },
      ],
      { reference: 'Seed funds' },
    ).expect(201);
  }

  async function balanceOf(
    merchantId: string,
    accountId: string,
  ): Promise<string> {
    const response = await request(server)
      .get(`/api/v1/ledger/accounts/${merchantId}/${accountId}/balance`)
      .query({ currency: 'USD' })
      .expect(200);

    return String(response.body.balance);
  }

  async function transactionCount(merchantId: string): Promise<number> {
    const response = await request(server)
      .get(`/api/v1/ledger/${merchantId}/transactions`)
      .expect(200);

    return (response.body.transactions as unknown[]).length;
  }

  it('creates accounts, posts a balanced funding transaction and reports balances', async () => {
    await fundPayable(MERCHANT_A);

    expect(await balanceOf(MERCHANT_A, 'merchant:payable')).toBe('100000');
    expect(await balanceOf(MERCHANT_A, 'platform:funding')).toBe('-100000');
    expect(await transactionCount(MERCHANT_A)).toBe(1);
  });

  it('returns a conflict when an account already exists', async () => {
    const response = await createAccount({
      merchantId: MERCHANT_A,
      accountId: 'merchant:payable',
      currency: 'USD',
      type: LedgerAccountType.LIABILITY,
      name: 'Duplicate payable',
    }).expect(409);

    expect(response.body.code).toBe('ACCOUNT_EXISTS');
  });

  it('replays an identical request without double-posting', async () => {
    const key = uniqueKey('idem');
    const entries = [
      {
        accountId: 'platform:funding',
        direction: 'DEBIT',
        amount: '5000',
        currency: 'USD',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '5000',
        currency: 'USD',
      },
    ];

    const first = await postTransaction(MERCHANT_A, entries, {
      idempotencyKey: key,
    }).expect(201);
    const replay = await postTransaction(MERCHANT_A, entries, {
      idempotencyKey: key,
    }).expect(200);

    expect(replay.body.replayed).toBe(true);
    expect(replay.body.transactionId).toBe(first.body.transactionId);
    expect(await balanceOf(MERCHANT_A, 'merchant:payable')).toBe('5000');
    expect(await transactionCount(MERCHANT_A)).toBe(1);
  });

  it('rejects the same idempotency key with a different payload', async () => {
    const key = uniqueKey('conflict');

    await postTransaction(
      MERCHANT_A,
      [
        {
          accountId: 'platform:funding',
          direction: 'DEBIT',
          amount: '1000',
          currency: 'USD',
        },
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT',
          amount: '1000',
          currency: 'USD',
        },
      ],
      { idempotencyKey: key },
    ).expect(201);

    const conflict = await postTransaction(
      MERCHANT_A,
      [
        {
          accountId: 'platform:funding',
          direction: 'DEBIT',
          amount: '2000',
          currency: 'USD',
        },
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT',
          amount: '2000',
          currency: 'USD',
        },
      ],
      { idempotencyKey: key },
    ).expect(409);

    expect(conflict.body.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(await balanceOf(MERCHANT_A, 'merchant:payable')).toBe('1000');
  });

  it('rejects an unbalanced transaction and writes nothing', async () => {
    const response = await postTransaction(MERCHANT_A, [
      {
        accountId: 'platform:funding',
        direction: 'DEBIT',
        amount: '1000',
        currency: 'USD',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '999',
        currency: 'USD',
      },
    ]).expect(400);

    expect(response.body.code).toBe('UNBALANCED_TRANSACTION');
    expect(await transactionCount(MERCHANT_A)).toBe(0);
    expect(await balanceOf(MERCHANT_A, 'merchant:payable')).toBe('0');
  });

  it('rejects a debit that would overdraw a merchant liability', async () => {
    await fundPayable(MERCHANT_A, '1000');

    const response = await postTransaction(MERCHANT_A, [
      {
        accountId: 'merchant:payable',
        direction: 'DEBIT',
        amount: '1500',
        currency: 'USD',
      },
      {
        accountId: 'platform:funding',
        direction: 'CREDIT',
        amount: '1500',
        currency: 'USD',
      },
    ]).expect(422);

    expect(response.body.code).toBe('INSUFFICIENT_FUNDS');
    expect(await balanceOf(MERCHANT_A, 'merchant:payable')).toBe('1000');
    expect(await transactionCount(MERCHANT_A)).toBe(1);
  });

  it('rejects a foreign currency entry and a missing account', async () => {
    const mismatch = await postTransaction(MERCHANT_A, [
      {
        accountId: 'platform:funding',
        direction: 'DEBIT',
        amount: '1000',
        currency: 'EUR',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '1000',
        currency: 'USD',
      },
    ]).expect(400);
    expect(mismatch.body.code).toBe('CURRENCY_MISMATCH');

    const missing = await postTransaction(MERCHANT_A, [
      {
        accountId: 'platform:missing',
        direction: 'DEBIT',
        amount: '1000',
        currency: 'USD',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '1000',
        currency: 'USD',
      },
    ]).expect(404);
    expect(missing.body.code).toBe('ACCOUNT_NOT_FOUND');
  });

  it('serialises concurrent posts with the same idempotency key', async () => {
    const key = uniqueKey('race');
    const entries = [
      {
        accountId: 'platform:funding',
        direction: 'DEBIT',
        amount: '700',
        currency: 'USD',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '700',
        currency: 'USD',
      },
    ];

    const [left, right] = await Promise.all([
      postTransaction(MERCHANT_A, entries, { idempotencyKey: key }),
      postTransaction(MERCHANT_A, entries, { idempotencyKey: key }),
    ]);

    expect([left.status, right.status].sort()).toEqual([200, 201]);
    expect(left.body.transactionId).toBe(right.body.transactionId);
    expect(await balanceOf(MERCHANT_A, 'merchant:payable')).toBe('700');
    expect(await transactionCount(MERCHANT_A)).toBe(1);
  });

  it('prevents a concurrent double spend', async () => {
    await fundPayable(MERCHANT_A, '1000');

    const spend = (suffix: string): Test =>
      postTransaction(
        MERCHANT_A,
        [
          {
            accountId: 'merchant:payable',
            direction: 'DEBIT',
            amount: '800',
            currency: 'USD',
          },
          {
            accountId: 'platform:funding',
            direction: 'CREDIT',
            amount: '800',
            currency: 'USD',
          },
        ],
        { idempotencyKey: uniqueKey(`spend-${suffix}`) },
      );

    const [left, right] = await Promise.all([spend('a'), spend('b')]);

    expect([left.status, right.status].sort()).toEqual([201, 422]);
    expect(await balanceOf(MERCHANT_A, 'merchant:payable')).toBe('200');
  });

  it('lists and fetches transactions within the tenant boundary', async () => {
    const posted = await fundPayable(MERCHANT_A);

    const list = await request(server)
      .get(`/api/v1/ledger/${MERCHANT_A}/transactions?limit=10`)
      .expect(200);
    expect(list.body.transactions).toHaveLength(1);
    expect(list.body.transactions[0].transactionId).toBe(
      posted.body.transactionId,
    );

    const detail = await request(server)
      .get(
        `/api/v1/ledger/${MERCHANT_A}/transactions/${posted.body.transactionId}`,
      )
      .expect(200);
    expect(detail.body.reference).toBe('Seed funds');

    await request(server)
      .get(
        `/api/v1/ledger/${MERCHANT_B}/transactions/${posted.body.transactionId}`,
      )
      .expect(404);

    const foreignList = await request(server)
      .get(`/api/v1/ledger/${MERCHANT_B}/transactions`)
      .expect(200);
    expect(foreignList.body.transactions).toHaveLength(0);
  });

  it('validates the request body before touching the database', async () => {
    const floatAmount = await postTransaction(MERCHANT_A, [
      {
        accountId: 'platform:funding',
        direction: 'DEBIT',
        amount: '10.50',
        currency: 'USD',
      },
      {
        accountId: 'merchant:payable',
        direction: 'CREDIT',
        amount: '10.50',
        currency: 'USD',
      },
    ]).expect(400);
    expect(floatAmount.body.code).toBe('INVALID_REQUEST');

    const shortKey = await postTransaction(
      MERCHANT_A,
      [
        {
          accountId: 'platform:funding',
          direction: 'DEBIT',
          amount: '100',
          currency: 'USD',
        },
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT',
          amount: '100',
          currency: 'USD',
        },
      ],
      { idempotencyKey: 'short' },
    ).expect(400);
    expect(shortKey.body.code).toBe('INVALID_REQUEST');
  });

  it('returns a typed error for a balance in the wrong currency', async () => {
    await fundPayable(MERCHANT_A);

    const response = await request(server)
      .get(`/api/v1/ledger/accounts/${MERCHANT_A}/merchant:payable/balance`)
      .query({ currency: 'EUR' })
      .expect(400);

    expect(response.body.code).toBe('CURRENCY_MISMATCH');
  });
});
