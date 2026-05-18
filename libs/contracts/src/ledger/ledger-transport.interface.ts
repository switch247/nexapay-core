/**
 * Money is always transported as an integer string of minor units so that no
 * JSON parser (or JavaScript number) can lose precision. The ledger itself
 * stores the value as BIGINT.
 */
export type MinorUnits = string;

export function parseMinorUnits(value: MinorUnits, field = 'amount'): bigint {
  if (!/^-?\d+$/.test(value)) {
    throw new LedgerTransportError(
      LedgerErrorCode.INVALID_AMOUNT,
      `${field} must be an integer string of minor units`,
    );
  }

  return BigInt(value);
}

export function formatMinorUnits(value: bigint): MinorUnits {
  return value.toString();
}

export enum LedgerErrorCode {
  INVALID_AMOUNT = 'INVALID_AMOUNT',
  INVALID_REQUEST = 'INVALID_REQUEST',
  ACCOUNT_NOT_FOUND = 'ACCOUNT_NOT_FOUND',
  INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS',
  IDEMPOTENCY_CONFLICT = 'IDEMPOTENCY_CONFLICT',
  LOCK_CONTENTION = 'LOCK_CONTENTION',
  TRANSPORT_TIMEOUT = 'TRANSPORT_TIMEOUT',
  TRANSPORT_UNAVAILABLE = 'TRANSPORT_UNAVAILABLE',
  DEADLINE_EXCEEDED = 'DEADLINE_EXCEEDED',
  INTERNAL = 'INTERNAL',
}

const RETRYABLE_CODES: ReadonlySet<LedgerErrorCode> = new Set([
  LedgerErrorCode.LOCK_CONTENTION,
  LedgerErrorCode.TRANSPORT_TIMEOUT,
  LedgerErrorCode.TRANSPORT_UNAVAILABLE,
  LedgerErrorCode.DEADLINE_EXCEEDED,
]);

export function isRetryableLedgerError(code: LedgerErrorCode): boolean {
  return RETRYABLE_CODES.has(code);
}

export class LedgerTransportError extends Error {
  constructor(
    readonly code: LedgerErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'LedgerTransportError';
  }
}

export interface LedgerEntryInput {
  readonly accountId: string;
  readonly direction: 'DEBIT' | 'CREDIT';
  readonly amount: MinorUnits;
  readonly currency: string;
}

export interface PostLedgerTransactionRequest {
  readonly merchantId: string;
  readonly idempotencyKey: string;
  readonly reference: string;
  readonly currency: string;
  readonly entries: readonly LedgerEntryInput[];
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface LedgerTransaction {
  readonly transactionId: string;
  readonly merchantId: string;
  readonly idempotencyKey: string;
  readonly currency: string;
  readonly createdAt: string;
}

/**
 * Transport-agnostic ledger client. `RestLedgerAdapter` and `GrpcLedgerAdapter`
 * implement it; consumers never depend on a concrete transport (Milestone 7).
 */
export interface ILedgerTransport {
  postTransaction(
    request: PostLedgerTransactionRequest,
  ): Promise<LedgerTransaction>;

  getBalance(
    merchantId: string,
    accountId: string,
    currency: string,
  ): Promise<MinorUnits>;
}
