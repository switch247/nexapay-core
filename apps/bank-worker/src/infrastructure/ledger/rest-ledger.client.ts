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

export interface RestLedgerClientOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
}

const KNOWN_CODES: ReadonlySet<string> = new Set(
  Object.values(LedgerErrorCode),
);

interface LedgerErrorBody {
  readonly code?: unknown;
  readonly message?: unknown;
}

/**
 * Compact HTTP client for the internal ledger API. The worker deliberately
 * does not import the gateway's transport stack: it only needs the three
 * operations required by settlement, and a separate adapter keeps the two
 * deployables independent.
 */
export class RestLedgerClient implements ILedgerTransport {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(
    options: RestLedgerClientOptions,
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
      return (await this.request('POST', '/api/v1/ledger/accounts', {
        merchantId: request.merchantId,
        accountId: request.accountId,
        currency: request.currency,
        type: request.type,
        name: request.name,
        allowNegative: request.allowNegative ?? false,
      })) as LedgerAccount;
    } catch (error) {
      if (
        error instanceof LedgerTransportError &&
        error.code === LedgerErrorCode.ACCOUNT_EXISTS
      ) {
        const account = (await this.request(
          'GET',
          `/api/v1/ledger/accounts/${encodeURIComponent(
            request.merchantId,
          )}/${encodeURIComponent(request.accountId)}`,
        )) as LedgerAccount;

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
    return (await this.request('POST', '/api/v1/ledger/transactions', {
      merchantId: request.merchantId,
      idempotencyKey: request.idempotencyKey,
      reference: request.reference,
      currency: request.currency,
      entries: request.entries,
      ...(request.metadata !== undefined ? { metadata: request.metadata } : {}),
    })) as LedgerTransaction;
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
      throw new LedgerTransportError(
        isAbortError(error)
          ? LedgerErrorCode.TRANSPORT_TIMEOUT
          : LedgerErrorCode.TRANSPORT_UNAVAILABLE,
        isAbortError(error)
          ? 'Ledger REST request timed out'
          : 'Ledger REST service is unavailable',
        error,
      );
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

    if (typeof code === 'string' && KNOWN_CODES.has(code)) {
      const message =
        typeof payload?.message === 'string'
          ? payload.message
          : `Ledger request failed with ${status}`;

      return new LedgerTransportError(code as LedgerErrorCode, message);
    }

    return new LedgerTransportError(
      status >= 500
        ? LedgerErrorCode.TRANSPORT_UNAVAILABLE
        : LedgerErrorCode.INVALID_REQUEST,
      rawText.length > 0 ? rawText : `Ledger request failed with ${status}`,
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
