import { LedgerAccountType, LedgerErrorCode } from '@nexapay/contracts';

import {
  type RestLedgerAdapterOptions,
  RestLedgerAdapter,
} from './rest-ledger.adapter';

const OPTIONS: RestLedgerAdapterOptions = {
  baseUrl: 'http://ledger.test/',
  timeoutMs: 1_000,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createAdapter(
  handler: (url: string, init: RequestInit) => Promise<Response>,
): RestLedgerAdapter {
  return new RestLedgerAdapter(OPTIONS, handler as typeof globalThis.fetch);
}

describe('RestLedgerAdapter', () => {
  it('posts an account to the internal ledger and maps the response', async () => {
    let capturedUrl = '';
    let capturedBody: Record<string, unknown> = {};

    const adapter = createAdapter(async (url, init) => {
      capturedUrl = url;
      capturedBody = JSON.parse(String(init.body)) as Record<string, unknown>;

      return jsonResponse(
        {
          merchantId: 'm-1',
          accountId: 'merchant:payable',
          currency: 'USD',
          type: LedgerAccountType.LIABILITY,
          name: 'Payable',
          allowNegative: false,
          balance: '0',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        201,
      );
    });

    const account = await adapter.ensureAccount({
      merchantId: 'm-1',
      accountId: 'merchant:payable',
      currency: 'USD',
      type: LedgerAccountType.LIABILITY,
      name: 'Payable',
    });

    expect(capturedUrl).toBe('http://ledger.test/api/v1/ledger/accounts');
    expect(capturedBody).toMatchObject({
      merchantId: 'm-1',
      accountId: 'merchant:payable',
      allowNegative: false,
    });
    expect(account.accountId).toBe('merchant:payable');
  });

  it('treats ACCOUNT_EXISTS as an idempotent ensureAccount', async () => {
    const adapter = createAdapter(async (url) => {
      if (url.endsWith('/accounts')) {
        return jsonResponse(
          { code: LedgerErrorCode.ACCOUNT_EXISTS, message: 'exists' },
          409,
        );
      }

      return jsonResponse({
        merchantId: 'm-1',
        accountId: 'merchant:payable',
        currency: 'USD',
        type: LedgerAccountType.LIABILITY,
        name: 'Payable',
        allowNegative: false,
        balance: '4200',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
    });

    const account = await adapter.ensureAccount({
      merchantId: 'm-1',
      accountId: 'merchant:payable',
      currency: 'USD',
      type: LedgerAccountType.LIABILITY,
      name: 'Payable',
    });

    expect(account.balance).toBe('4200');
  });

  it('rejects an existing account in a different currency', async () => {
    const adapter = createAdapter(async (url) => {
      if (url.endsWith('/accounts')) {
        return jsonResponse(
          { code: LedgerErrorCode.ACCOUNT_EXISTS, message: 'exists' },
          409,
        );
      }

      return jsonResponse({
        merchantId: 'm-1',
        accountId: 'merchant:payable',
        currency: 'EUR',
        type: LedgerAccountType.LIABILITY,
        name: 'Payable',
        allowNegative: false,
        balance: '0',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
    });

    await expect(
      adapter.ensureAccount({
        merchantId: 'm-1',
        accountId: 'merchant:payable',
        currency: 'USD',
        type: LedgerAccountType.LIABILITY,
        name: 'Payable',
      }),
    ).rejects.toMatchObject({ code: LedgerErrorCode.CURRENCY_MISMATCH });
  });

  it('maps a typed ledger error response to a transport error', async () => {
    const adapter = createAdapter(async () =>
      jsonResponse(
        {
          code: LedgerErrorCode.IDEMPOTENCY_CONFLICT,
          message: 'different payload',
        },
        409,
      ),
    );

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
      message: 'different payload',
    });
  });

  it('maps a transport failure to TIMEOUT and a network failure to UNAVAILABLE', async () => {
    const timeout = createAdapter(async () => {
      throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    });
    const network = createAdapter(async () => {
      throw new Error('connect ECONNREFUSED');
    });

    await expect(timeout.getBalance('m-1', 'a:b', 'USD')).rejects.toMatchObject(
      {
        code: LedgerErrorCode.TRANSPORT_TIMEOUT,
      },
    );
    await expect(network.getBalance('m-1', 'a:b', 'USD')).rejects.toMatchObject(
      {
        code: LedgerErrorCode.TRANSPORT_UNAVAILABLE,
      },
    );
  });

  it('reads a balance from the balance endpoint', async () => {
    let capturedUrl = '';

    const adapter = createAdapter(async (url) => {
      capturedUrl = url;
      return jsonResponse({ balance: '12345' });
    });

    await expect(
      adapter.getBalance('m-1', 'merchant:payable', 'USD'),
    ).resolves.toBe('12345');
    expect(capturedUrl).toBe(
      'http://ledger.test/api/v1/ledger/accounts/m-1/merchant%3Apayable/balance?currency=USD',
    );
  });

  it('treats a malformed success body as INTERNAL', async () => {
    const adapter = createAdapter(async () => jsonResponse({ balance: 12 }));

    await expect(
      adapter.getBalance('m-1', 'merchant:payable', 'USD'),
    ).rejects.toMatchObject({ code: LedgerErrorCode.INTERNAL });
  });
});
