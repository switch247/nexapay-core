import {
  type CreateLedgerAccountRequest,
  type ILedgerTransport,
  LedgerErrorCode,
  type LedgerAccount,
  type LedgerTransaction,
  LedgerTransportError,
  type MinorUnits,
  type PostLedgerTransactionRequest,
} from '@nexapay/contracts';

import { isLedgerErrorCode } from './ledger-transport-errors';

export interface RestLedgerAdapterOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
}

interface LedgerErrorBody {
  readonly code?: unknown;
  readonly message?: unknown;
}

/**
 * HTTP fallback implementation of `ILedgerTransport`. Used when
 * `TRANSPORT_MODE=rest`; both transports must behave identically so switching
 * is a configuration decision, not a code change.
 */
export class RestLedgerAdapter implements ILedgerTransport {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(
    options: RestLedgerAdapterOptions,
    fetchImpl: typeof globalThis.fetch = globalThis.fetch,
  ) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = fetchImpl;
  }

  async ensureAccount(
    request: CreateLedgerAccountRequest,
  ): Promise<LedgerAccount> {
    try {
      const body = await this.request('POST', '/api/v1/ledger/accounts', {
        merchantId: request.merchantId,
        accountId: request.accountId,
        currency: request.currency,
        type: request.type,
        name: request.name,
        allowNegative: request.allowNegative ?? false,
      });

      return body as LedgerAccount;
    } catch (error) {
      // `ensureAccount` is idempotent across both transports: an account that
      // already exists is returned, but a currency clash is still a conflict.
      if (
        error instanceof LedgerTransportError &&
        error.code === LedgerErrorCode.ACCOUNT_EXISTS
      ) {
        const account = await this.getAccount(
          request.merchantId,
          request.accountId,
        );

        if (account.currency !== request.currency) {
          throw new LedgerTransportError(
            LedgerErrorCode.CURRENCY_MISMATCH,
            `Account ${request.accountId} already exists in ${account.currency}`,
          );
        }

        return account;
      }

      throw error;
    }
  }

  async postTransaction(
    request: PostLedgerTransactionRequest,
  ): Promise<LedgerTransaction> {
    const body = await this.request('POST', '/api/v1/ledger/transactions', {
      merchantId: request.merchantId,
      idempotencyKey: request.idempotencyKey,
      reference: request.reference,
      currency: request.currency,
      entries: request.entries,
      ...(request.metadata !== undefined ? { metadata: request.metadata } : {}),
    });

    return body as LedgerTransaction;
  }

  async getBalance(
    merchantId: string,
    accountId: string,
    currency: string,
  ): Promise<MinorUnits> {
    const path = `/api/v1/ledger/accounts/${encodeURIComponent(
      merchantId,
    )}/${encodeURIComponent(accountId)}/balance?currency=${encodeURIComponent(
      currency,
    )}`;
    const body = (await this.request('GET', path)) as { balance?: unknown };

    if (typeof body.balance !== 'string') {
      throw new LedgerTransportError(
        LedgerErrorCode.INTERNAL,
        'Ledger returned a malformed balance response',
      );
    }

    return body.balance;
  }

  private async getAccount(
    merchantId: string,
    accountId: string,
  ): Promise<LedgerAccount> {
    const path = `/api/v1/ledger/accounts/${encodeURIComponent(
      merchantId,
    )}/${encodeURIComponent(accountId)}`;

    return (await this.request('GET', path)) as LedgerAccount;
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    payload?: unknown,
  ): Promise<unknown> {
    let response: Response;

    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers:
          payload === undefined
            ? { accept: 'application/json' }
            : {
                accept: 'application/json',
                'content-type': 'application/json',
              },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw this.mapTransportFailure(error);
    }

    const text = await response.text();
    const body = parseJson(text);

    if (!response.ok) {
      throw this.mapErrorResponse(response.status, body, text);
    }

    return body;
  }

  private mapErrorResponse(
    status: number,
    body: unknown,
    rawText: string,
  ): LedgerTransportError {
    const payload = isRecord(body) ? (body as LedgerErrorBody) : undefined;
    const code = payload?.code;

    if (isLedgerErrorCode(code)) {
      const message =
        typeof payload?.message === 'string'
          ? payload.message
          : `Ledger request failed with ${status}`;
      return new LedgerTransportError(code, message);
    }

    return new LedgerTransportError(
      status >= 500
        ? LedgerErrorCode.TRANSPORT_UNAVAILABLE
        : LedgerErrorCode.INVALID_REQUEST,
      rawText.length > 0 ? rawText : `Ledger request failed with ${status}`,
    );
  }

  private mapTransportFailure(error: unknown): LedgerTransportError {
    if (isAbortError(error)) {
      return new LedgerTransportError(
        LedgerErrorCode.TRANSPORT_TIMEOUT,
        'Ledger REST request timed out',
        error,
      );
    }

    return new LedgerTransportError(
      LedgerErrorCode.TRANSPORT_UNAVAILABLE,
      'Ledger REST service is unavailable',
      error,
    );
  }
}

function parseJson(text: string): unknown {
  if (text.length === 0) {
    return undefined;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isAbortError(error: unknown): boolean {
  return (
    isRecord(error) &&
    (error['name'] === 'AbortError' || error['name'] === 'TimeoutError')
  );
}
