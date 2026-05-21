import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClientAsync } from 'soap';

import type { Env } from '@nexapay/common';
import {
  BankAccountStatus,
  BankErrorCode,
  BankGatewayError,
  BankTransferStatus,
  type BankAccount,
  type BankTransfer,
  type BankTransferRequest,
  type IBankGateway,
} from '@nexapay/contracts';

/** Per-call options understood by `soap`'s HTTP client (axios). */
export interface SoapCallOptions {
  readonly timeout?: number;
}

/**
 * The subset of a `soap` client this adapter uses. Declaring it locally keeps
 * unit tests free of the WSDL parser and of `soap` internals.
 */
export interface SoapBankClient {
  GetAccountAsync(
    args: Record<string, string>,
    options?: SoapCallOptions,
  ): Promise<readonly unknown[]>;
  SubmitTransferAsync(
    args: Record<string, string>,
    options?: SoapCallOptions,
  ): Promise<readonly unknown[]>;
  GetTransferStatusAsync(
    args: Record<string, string>,
    options?: SoapCallOptions,
  ): Promise<readonly unknown[]>;
}

export type SoapBankClientFactory = (
  url: string,
  timeoutMs: number,
) => Promise<SoapBankClient>;

export const SOAP_BANK_CLIENT_FACTORY = Symbol('SOAP_BANK_CLIENT_FACTORY');

/**
 * Production factory: fetches the WSDL and builds a promisified client. The
 * deadline is applied per operation instead of to the WSDL fetch, because
 * `soap` only forwards per-call options to the operation request.
 */
export const createSoapBankClient: SoapBankClientFactory = async (url) => {
  const client = await createClientAsync(url);
  // The WSDL advertises a fixed sandbox address; honour the configured URL so
  // tests and deployments can pin a different port without editing the WSDL.
  client.setEndpoint(url);
  return client as unknown as SoapBankClient;
};

const MINOR_UNITS = /^\d+$/;
const CURRENCY = /^[A-Z]{3}$/;
const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
]);

/**
 * `IBankGateway` over the legacy SOAP contract.
 *
 * One client (and therefore one WSDL parse) is cached per process; a failed
 * creation is forgotten so the next call retries instead of pinning the
 * process to a dead bank. Every call carries the configured deadline, and all
 * failures become `BankGatewayError` with a stable code.
 */
@Injectable()
export class SoapBankGateway implements IBankGateway, OnApplicationShutdown {
  private readonly logger = new Logger(SoapBankGateway.name);
  private readonly url: string;
  private readonly timeoutMs: number;
  private readonly factory: SoapBankClientFactory;
  private clientPromise: Promise<SoapBankClient> | null = null;

  constructor(
    config: ConfigService<Env, true>,
    @Optional()
    @Inject(SOAP_BANK_CLIENT_FACTORY)
    factory?: SoapBankClientFactory,
  ) {
    this.url = config.get('BANK_SOAP_URL', { infer: true });
    this.timeoutMs = config.get('BANK_SOAP_TIMEOUT_MS', { infer: true });
    this.factory = factory ?? createSoapBankClient;
  }

  async getAccount(accountNumber: string): Promise<BankAccount> {
    return this.invoke(
      'GetAccount',
      (client) =>
        client.GetAccountAsync({ accountNumber }, { timeout: this.timeoutMs }),
      parseAccount,
    );
  }

  async submitTransfer(request: BankTransferRequest): Promise<BankTransfer> {
    return this.invoke(
      'SubmitTransfer',
      (client) =>
        client.SubmitTransferAsync(
          {
            transferId: request.transferId,
            debitAccount: request.debitAccount,
            creditAccount: request.creditAccount,
            amount: request.amount,
            currency: request.currency,
            reference: request.reference,
          },
          { timeout: this.timeoutMs },
        ),
      parseTransfer,
    );
  }

  async getTransferStatus(transferId: string): Promise<BankTransfer> {
    return this.invoke(
      'GetTransferStatus',
      (client) =>
        client.GetTransferStatusAsync(
          { transferId },
          { timeout: this.timeoutMs },
        ),
      parseTransfer,
    );
  }

  onApplicationShutdown(): void {
    this.clientPromise = null;
  }

  private async invoke<T>(
    operation: string,
    call: (client: SoapBankClient) => Promise<readonly unknown[]>,
    parse: (value: unknown) => T,
  ): Promise<T> {
    let client: SoapBankClient;

    try {
      client = await this.client();
    } catch (error) {
      throw this.mapError(error);
    }

    try {
      const [result] = await call(client);
      return parse(result);
    } catch (error) {
      const mapped = this.mapError(error);
      this.logger.warn(
        `Bank ${operation} failed: ${mapped.code} (${mapped.message})`,
      );
      throw mapped;
    }
  }

  private client(): Promise<SoapBankClient> {
    if (this.clientPromise === null) {
      const promise = this.factory(this.url, this.timeoutMs);
      this.clientPromise = promise;
      // A rejected creation must not be cached: the bank may come back.
      void promise.catch(() => {
        if (this.clientPromise === promise) {
          this.clientPromise = null;
        }
      });
    }

    return this.clientPromise;
  }

  private mapError(error: unknown): BankGatewayError {
    if (error instanceof BankGatewayError) {
      return error;
    }

    const fault = readFault(error);
    if (fault !== null) {
      return new BankGatewayError(
        toErrorCode(fault.code),
        fault.message.length > 0 ? fault.message : 'Bank rejected the request',
        { cause: error },
      );
    }

    const detail = asRecord(error);
    const code = typeof detail?.code === 'string' ? detail.code : '';
    const message = error instanceof Error ? error.message : String(error);

    if (
      code === 'ECONNABORTED' ||
      code === 'ETIMEDOUT' ||
      /timeout/i.test(message)
    ) {
      return new BankGatewayError(
        BankErrorCode.TIMEOUT,
        'The bank did not answer before the deadline',
        { cause: error },
      );
    }

    if (NETWORK_CODES.has(code)) {
      return new BankGatewayError(
        BankErrorCode.UNAVAILABLE,
        'The bank endpoint is unreachable',
        { cause: error },
      );
    }

    if (typeof detail?.body === 'string') {
      return new BankGatewayError(
        BankErrorCode.MALFORMED_RESPONSE,
        'The bank returned a response that is not valid SOAP',
        { cause: error },
      );
    }

    return new BankGatewayError(
      BankErrorCode.UPSTREAM_FAULT,
      message.length > 0 ? message : 'The bank failed unexpectedly',
      { cause: error },
    );
  }
}

function parseAccount(value: unknown): BankAccount {
  const record = requireRecord(value, 'account');

  return {
    accountNumber: requireString(record, 'accountNumber'),
    accountName: requireString(record, 'accountName'),
    currency: requirePattern(record, 'currency', CURRENCY),
    balance: requirePattern(record, 'balance', MINOR_UNITS),
    status: parseAccountStatus(requireString(record, 'status')),
  };
}

function parseTransfer(value: unknown): BankTransfer {
  const record = requireRecord(value, 'transfer');

  return {
    transferId: requireString(record, 'transferId'),
    bankReference: requireString(record, 'bankReference'),
    status: parseTransferStatus(requireString(record, 'status')),
    amount: requirePattern(record, 'amount', MINOR_UNITS),
    currency: requirePattern(record, 'currency', CURRENCY),
    createdAt: requireString(record, 'createdAt'),
    replayed: parseBoolean(record.replayed),
  };
}

function parseAccountStatus(value: string): BankAccountStatus {
  if (value === BankAccountStatus.ACTIVE) {
    return BankAccountStatus.ACTIVE;
  }

  if (value === BankAccountStatus.BLOCKED) {
    return BankAccountStatus.BLOCKED;
  }

  throw malformed(`Unknown account status "${value}"`);
}

function parseTransferStatus(value: string): BankTransferStatus {
  for (const status of Object.values(BankTransferStatus)) {
    if (value === status) {
      return status;
    }
  }

  throw malformed(`Unknown transfer status "${value}"`);
}

function parseBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }

  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  throw malformed('Missing replayed flag');
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  const record = asRecord(value);

  if (record === null) {
    throw malformed(`The bank response has no ${label} body`);
  }

  return record;
}

function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key];

  if (typeof value !== 'string' || value.length === 0) {
    throw malformed(`The bank response is missing "${key}"`);
  }

  return value;
}

function requirePattern(
  record: Record<string, unknown>,
  key: string,
  pattern: RegExp,
): string {
  const value = requireString(record, key);

  if (!pattern.test(value)) {
    throw malformed(`The bank response has an invalid "${key}"`);
  }

  return value;
}

function malformed(message: string): BankGatewayError {
  return new BankGatewayError(BankErrorCode.MALFORMED_RESPONSE, message);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

const KNOWN_CODES = new Set<string>(Object.values(BankErrorCode));

interface SoapFault {
  readonly code: string;
  readonly message: string;
}

/**
 * A SOAP fault reaches the client as an `Error` whose `root` holds the parsed
 * envelope; its message is also prefixed with the faultcode. Read both so a
 * library change degrades to the message form instead of losing the code.
 */
function readFault(error: unknown): SoapFault | null {
  const root = asRecord(asRecord(error)?.root);
  const envelope = asRecord(root?.Envelope);
  const body = asRecord(envelope?.Body);
  const fault = asRecord(body?.Fault);

  if (fault !== null) {
    const code = readFaultText(fault.faultcode);
    const message = readFaultText(fault.faultstring);

    if (code !== null) {
      return { code, message: message ?? '' };
    }
  }

  const message = error instanceof Error ? error.message : '';
  const match = /^([A-Z][A-Z0-9_]+):\s*([\s\S]*)$/.exec(message);

  if (match !== null && match[1] !== undefined && KNOWN_CODES.has(match[1])) {
    return { code: match[1], message: match[2] ?? '' };
  }

  return null;
}

function readFaultText(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }

  const record = asRecord(value);

  return typeof record?.$value === 'string' ? record.$value : null;
}

function toErrorCode(code: string): BankErrorCode {
  return KNOWN_CODES.has(code)
    ? (code as BankErrorCode)
    : BankErrorCode.UPSTREAM_FAULT;
}
