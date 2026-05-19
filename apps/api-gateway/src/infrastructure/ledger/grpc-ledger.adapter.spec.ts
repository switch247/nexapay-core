import {
  type ClientUnaryCall,
  Metadata,
  type ServiceError,
  status,
} from '@grpc/grpc-js';

import { LedgerAccountType, LedgerErrorCode } from '@nexapay/contracts';

import {
  GrpcLedgerAdapter,
  type GrpcLedgerAdapterOptions,
  type GrpcLedgerClient,
} from './grpc-ledger.adapter';

const OPTIONS: GrpcLedgerAdapterOptions = {
  url: '127.0.0.1:50051',
  timeoutMs: 1_000,
};

const EMPTY_CALL = {} as ClientUnaryCall;

type Outcome =
  | { readonly response: Record<string, unknown> }
  | { readonly error: ServiceError };

function settle<TResponse>(
  outcome: Outcome,
  callback: (error: ServiceError | null, response: TResponse) => void,
): void {
  if ('error' in outcome) {
    callback(outcome.error, undefined as TResponse);
    return;
  }

  callback(null, outcome.response as TResponse);
}

function grpcError(code: status, details: string): ServiceError {
  return {
    code,
    details,
    metadata: new Metadata(),
    message: details,
    name: 'ServiceError',
  };
}

function createClient(handlers: {
  ensureAccount: (request: Record<string, unknown>) => Outcome;
  postTransaction: (request: Record<string, unknown>) => Outcome;
  getBalance: (request: Record<string, unknown>) => Outcome;
  close?: () => void;
}): GrpcLedgerClient {
  return {
    EnsureAccount: (request, _metadata, _options, callback) => {
      settle(handlers.ensureAccount(request), callback);
      return EMPTY_CALL;
    },
    PostTransaction: (request, _metadata, _options, callback) => {
      settle(handlers.postTransaction(request), callback);
      return EMPTY_CALL;
    },
    GetBalance: (request, _metadata, _options, callback) => {
      settle(handlers.getBalance(request), callback);
      return EMPTY_CALL;
    },
    close: handlers.close ?? (() => undefined),
  };
}

const ACCOUNT_RESPONSE = {
  merchant_id: 'm-1',
  account_id: 'merchant:payable',
  currency: 'USD',
  type: LedgerAccountType.LIABILITY,
  name: 'Payable',
  allow_negative: false,
  balance: '4200',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

describe('GrpcLedgerAdapter', () => {
  it('maps ensureAccount to the snake_case wire contract', async () => {
    const client = createClient({
      ensureAccount: (request) => {
        expect(request).toMatchObject({
          merchant_id: 'm-1',
          account_id: 'merchant:payable',
          allow_negative: true,
        });
        return { response: ACCOUNT_RESPONSE };
      },
      postTransaction: () => ({ response: {} }),
      getBalance: () => ({ response: {} }),
    });

    const adapter = new GrpcLedgerAdapter(OPTIONS, () => client);
    const account = await adapter.ensureAccount({
      merchantId: 'm-1',
      accountId: 'merchant:payable',
      currency: 'USD',
      type: LedgerAccountType.LIABILITY,
      name: 'Payable',
      allowNegative: true,
    });

    expect(account).toMatchObject({
      merchantId: 'm-1',
      accountId: 'merchant:payable',
      currency: 'USD',
      balance: '4200',
    });
  });

  it('posts entries and restores the replayed flag', async () => {
    const client = createClient({
      ensureAccount: () => ({ response: {} }),
      postTransaction: (request) => {
        expect(request['entries']).toEqual([
          {
            account_id: 'platform:clearing',
            direction: 'DEBIT',
            amount: '1050',
            currency: 'USD',
          },
          {
            account_id: 'merchant:payable',
            direction: 'CREDIT',
            amount: '1020',
            currency: 'USD',
          },
          {
            account_id: 'platform:fees',
            direction: 'CREDIT',
            amount: '30',
            currency: 'USD',
          },
        ]);

        return {
          response: {
            transaction_id: 'tx-1',
            merchant_id: 'm-1',
            idempotency_key: 'charge-0001',
            reference: 'Charge',
            currency: 'USD',
            created_at: '2026-01-01T00:00:00.000Z',
            replayed: true,
          },
        };
      },
      getBalance: () => ({ response: {} }),
    });

    const adapter = new GrpcLedgerAdapter(OPTIONS, () => client);
    const transaction = await adapter.postTransaction({
      merchantId: 'm-1',
      idempotencyKey: 'charge-0001',
      reference: 'Charge',
      currency: 'USD',
      entries: [
        {
          accountId: 'platform:clearing',
          direction: 'DEBIT',
          amount: '1050',
          currency: 'USD',
        },
        {
          accountId: 'merchant:payable',
          direction: 'CREDIT',
          amount: '1020',
          currency: 'USD',
        },
        {
          accountId: 'platform:fees',
          direction: 'CREDIT',
          amount: '30',
          currency: 'USD',
        },
      ],
      metadata: { order: 'A' },
    });

    expect(transaction).toMatchObject({
      transactionId: 'tx-1',
      replayed: true,
    });
  });

  it('decodes the domain error code from the status details', async () => {
    const client = createClient({
      ensureAccount: () => ({ response: {} }),
      postTransaction: () => ({
        error: grpcError(
          status.ABORTED,
          JSON.stringify({
            code: LedgerErrorCode.IDEMPOTENCY_CONFLICT,
            message: 'payload mismatch',
          }),
        ),
      }),
      getBalance: () => ({ response: {} }),
    });

    const adapter = new GrpcLedgerAdapter(OPTIONS, () => client);

    await expect(
      adapter.postTransaction({
        merchantId: 'm-1',
        idempotencyKey: 'charge-0001',
        reference: 'Charge',
        currency: 'USD',
        entries: [
          {
            accountId: 'platform:clearing',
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
      }),
    ).rejects.toMatchObject({
      code: LedgerErrorCode.IDEMPOTENCY_CONFLICT,
      message: 'payload mismatch',
    });
  });

  it('falls back to the gRPC status when details are not JSON', async () => {
    const unavailable = createClient({
      ensureAccount: () => ({ response: {} }),
      postTransaction: () => ({ response: {} }),
      getBalance: () => ({
        error: grpcError(status.UNAVAILABLE, 'socket closed'),
      }),
    });
    const deadline = createClient({
      ensureAccount: () => ({ response: {} }),
      postTransaction: () => ({ response: {} }),
      getBalance: () => ({
        error: grpcError(status.DEADLINE_EXCEEDED, 'deadline exceeded'),
      }),
    });

    await expect(
      new GrpcLedgerAdapter(OPTIONS, () => unavailable).getBalance(
        'm-1',
        'a:b',
        'USD',
      ),
    ).rejects.toMatchObject({ code: LedgerErrorCode.TRANSPORT_UNAVAILABLE });
    await expect(
      new GrpcLedgerAdapter(OPTIONS, () => deadline).getBalance(
        'm-1',
        'a:b',
        'USD',
      ),
    ).rejects.toMatchObject({ code: LedgerErrorCode.DEADLINE_EXCEEDED });
  });

  it('returns the raw balance string and closes the client', async () => {
    const close = jest.fn();
    const client = createClient({
      ensureAccount: () => ({ response: {} }),
      postTransaction: () => ({ response: {} }),
      getBalance: () => ({ response: { balance: '9223372036854775807' } }),
      close,
    });

    const adapter = new GrpcLedgerAdapter(OPTIONS, () => client);

    await expect(
      adapter.getBalance('m-1', 'merchant:payable', 'USD'),
    ).resolves.toBe('9223372036854775807');

    adapter.close();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
