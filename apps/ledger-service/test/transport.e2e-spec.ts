import type { NestExpressApplication } from '@nestjs/platform-express';

import {
  type ILedgerTransport,
  LedgerAccountType,
  LedgerErrorCode,
} from '@nexapay/contracts';

import { GrpcLedgerAdapter } from '../../api-gateway/src/infrastructure/ledger/grpc-ledger.adapter';
import { RestLedgerAdapter } from '../../api-gateway/src/infrastructure/ledger/rest-ledger.adapter';
import {
  createLedgerTransportApp,
  type LedgerTransportApp,
} from './support/create-ledger-app';
import {
  MERCHANT_A,
  MERCHANT_B,
  resetLedgerState,
  uniqueKey,
} from './support/ledger-state';

jest.setTimeout(120_000);

const TIMEOUT_MS = 10_000;

describe('ledger transport parity (e2e)', () => {
  let transportApp: LedgerTransportApp;
  let app: NestExpressApplication;
  let rest: RestLedgerAdapter;
  let grpc: GrpcLedgerAdapter;

  beforeAll(async () => {
    transportApp = await createLedgerTransportApp();
    app = transportApp.app;

    // The gateway's real adapters, not test doubles: only the base URLs differ.
    rest = new RestLedgerAdapter({
      baseUrl: transportApp.httpBaseUrl,
      timeoutMs: TIMEOUT_MS,
    });
    grpc = new GrpcLedgerAdapter({
      url: transportApp.grpcUrl,
      timeoutMs: TIMEOUT_MS,
    });
  });

  afterAll(async () => {
    grpc.close();
    await app.close();
  });

  beforeEach(async () => {
    await resetLedgerState(app);
    await seedAccounts(rest, MERCHANT_A);
    await seedAccounts(rest, MERCHANT_B);
  });

  async function seedAccounts(
    ledger: ILedgerTransport,
    merchantId: string,
  ): Promise<void> {
    const accounts = [
      {
        accountId: 'platform:funding',
        type: LedgerAccountType.ASSET,
        name: 'Funding source',
        allowNegative: true,
      },
      {
        accountId: 'platform:clearing',
        type: LedgerAccountType.ASSET,
        name: 'Card clearing',
        allowNegative: true,
      },
      {
        accountId: 'merchant:payable',
        type: LedgerAccountType.LIABILITY,
        name: 'Merchant payable',
        allowNegative: false,
      },
      {
        accountId: 'platform:fees',
        type: LedgerAccountType.REVENUE,
        name: 'Fee revenue',
        allowNegative: false,
      },
    ];

    for (const account of accounts) {
      await ledger.ensureAccount({
        merchantId,
        currency: 'USD',
        ...account,
      });
    }
  }

  function fundRequest(
    merchantId: string,
    amount: string,
    key: string = uniqueKey('fund'),
  ) {
    return {
      merchantId,
      idempotencyKey: key,
      reference: 'Seed funds',
      currency: 'USD',
      entries: [
        {
          accountId: 'platform:funding',
          direction: 'DEBIT' as const,
          amount,
          currency: 'USD',
        },
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT' as const,
          amount,
          currency: 'USD',
        },
      ],
    };
  }

  function spendRequest(
    merchantId: string,
    amount: string,
    key: string = uniqueKey('spend'),
  ) {
    return {
      merchantId,
      idempotencyKey: key,
      reference: 'Spend',
      currency: 'USD',
      entries: [
        {
          accountId: 'merchant:payable',
          direction: 'DEBIT' as const,
          amount,
          currency: 'USD',
        },
        {
          accountId: 'platform:funding',
          direction: 'CREDIT' as const,
          amount,
          currency: 'USD',
        },
      ],
    };
  }

  it('returns identical balances over REST and gRPC', async () => {
    await grpc.postTransaction(fundRequest(MERCHANT_A, '25000'));

    const [restBalance, grpcBalance] = await Promise.all([
      rest.getBalance(MERCHANT_A, 'merchant:payable', 'USD'),
      grpc.getBalance(MERCHANT_A, 'merchant:payable', 'USD'),
    ]);

    expect(restBalance).toBe('25000');
    expect(grpcBalance).toBe(restBalance);
  });

  it('replays the same idempotency key across transports', async () => {
    const key = uniqueKey('cross-replay');
    const request = fundRequest(MERCHANT_A, '7000', key);

    const first = await rest.postTransaction(request);
    const replay = await grpc.postTransaction(request);
    const replayAgain = await rest.postTransaction(request);

    expect(first.replayed).toBe(false);
    expect(replay.transactionId).toBe(first.transactionId);
    expect(replay.replayed).toBe(true);
    expect(replayAgain.transactionId).toBe(first.transactionId);
    expect(replayAgain.replayed).toBe(true);
    expect(await grpc.getBalance(MERCHANT_A, 'merchant:payable', 'USD')).toBe(
      '7000',
    );
  });

  it('rejects the same key with a different payload on both transports', async () => {
    const key = uniqueKey('cross-conflict');
    await rest.postTransaction(fundRequest(MERCHANT_A, '1000', key));

    const restConflict = rest.postTransaction(
      fundRequest(MERCHANT_A, '2000', key),
    );
    const grpcConflict = grpc.postTransaction(
      fundRequest(MERCHANT_A, '3000', key),
    );

    await expect(restConflict).rejects.toMatchObject({
      code: LedgerErrorCode.IDEMPOTENCY_CONFLICT,
    });
    await expect(grpcConflict).rejects.toMatchObject({
      code: LedgerErrorCode.IDEMPOTENCY_CONFLICT,
    });
  });

  it('surfaces the same domain error codes over both transports', async () => {
    await rest.postTransaction(fundRequest(MERCHANT_A, '1000'));

    const unbalanced = {
      merchantId: MERCHANT_A,
      reference: 'Broken',
      currency: 'USD',
      entries: [
        {
          accountId: 'platform:funding',
          direction: 'DEBIT' as const,
          amount: '100',
          currency: 'USD',
        },
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT' as const,
          amount: '99',
          currency: 'USD',
        },
      ],
    };

    await expect(
      rest.postTransaction({
        ...unbalanced,
        idempotencyKey: uniqueKey('unbalanced-rest'),
      }),
    ).rejects.toMatchObject({ code: LedgerErrorCode.UNBALANCED_TRANSACTION });

    await expect(
      grpc.postTransaction({
        ...unbalanced,
        idempotencyKey: uniqueKey('unbalanced-grpc'),
      }),
    ).rejects.toMatchObject({ code: LedgerErrorCode.UNBALANCED_TRANSACTION });

    await expect(
      rest.postTransaction(spendRequest(MERCHANT_A, '1500')),
    ).rejects.toMatchObject({ code: LedgerErrorCode.INSUFFICIENT_FUNDS });

    await expect(
      grpc.postTransaction(spendRequest(MERCHANT_A, '1500')),
    ).rejects.toMatchObject({ code: LedgerErrorCode.INSUFFICIENT_FUNDS });

    const missingAccount = {
      merchantId: MERCHANT_A,
      reference: 'Missing',
      currency: 'USD',
      entries: [
        {
          accountId: 'platform:missing',
          direction: 'DEBIT' as const,
          amount: '100',
          currency: 'USD',
        },
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT' as const,
          amount: '100',
          currency: 'USD',
        },
      ],
    };

    await expect(
      rest.postTransaction({
        ...missingAccount,
        idempotencyKey: uniqueKey('missing-rest'),
      }),
    ).rejects.toMatchObject({ code: LedgerErrorCode.ACCOUNT_NOT_FOUND });

    await expect(
      grpc.postTransaction({
        ...missingAccount,
        idempotencyKey: uniqueKey('missing-grpc'),
      }),
    ).rejects.toMatchObject({ code: LedgerErrorCode.ACCOUNT_NOT_FOUND });

    expect(await rest.getBalance(MERCHANT_A, 'merchant:payable', 'USD')).toBe(
      '1000',
    );
  });

  it('keeps ensureAccount idempotent on both transports', async () => {
    const request = {
      merchantId: MERCHANT_A,
      accountId: 'merchant:payable',
      currency: 'USD',
      type: LedgerAccountType.LIABILITY,
      name: 'Merchant payable',
    };

    const viaRest = await rest.ensureAccount(request);
    const viaGrpc = await grpc.ensureAccount(request);

    expect(viaRest.accountId).toBe('merchant:payable');
    expect(viaGrpc.accountId).toBe('merchant:payable');
    expect(viaGrpc.balance).toBe(viaRest.balance);

    await expect(
      rest.ensureAccount({ ...request, currency: 'EUR' }),
    ).rejects.toMatchObject({ code: LedgerErrorCode.CURRENCY_MISMATCH });
    await expect(
      grpc.ensureAccount({ ...request, currency: 'EUR' }),
    ).rejects.toMatchObject({ code: LedgerErrorCode.CURRENCY_MISMATCH });
  });

  it('preserves BIGINT-scale amounts over gRPC', async () => {
    const amount = '9007199254740993'; // 2^53 + 1: not representable as a JS number

    await grpc.postTransaction(fundRequest(MERCHANT_A, amount));

    expect(await rest.getBalance(MERCHANT_A, 'merchant:payable', 'USD')).toBe(
      amount,
    );
    expect(await grpc.getBalance(MERCHANT_A, 'merchant:payable', 'USD')).toBe(
      amount,
    );
  });

  it('serialises a concurrent cross-transport retry to one posting', async () => {
    const key = uniqueKey('cross-race');
    const request = fundRequest(MERCHANT_A, '4200', key);

    const [viaRest, viaGrpc] = await Promise.all([
      rest.postTransaction(request),
      grpc.postTransaction(request),
    ]);

    expect(viaRest.transactionId).toBe(viaGrpc.transactionId);
    expect([viaRest.replayed, viaGrpc.replayed].sort()).toEqual([false, true]);
    expect(await rest.getBalance(MERCHANT_A, 'merchant:payable', 'USD')).toBe(
      '4200',
    );
  });

  it('keeps tenants isolated over gRPC', async () => {
    await grpc.postTransaction(fundRequest(MERCHANT_A, '500'));

    expect(await rest.getBalance(MERCHANT_B, 'merchant:payable', 'USD')).toBe(
      '0',
    );
  });
});
