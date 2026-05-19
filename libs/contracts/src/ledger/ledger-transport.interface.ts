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
  ACCOUNT_EXISTS = 'ACCOUNT_EXISTS',
  TRANSACTION_NOT_FOUND = 'TRANSACTION_NOT_FOUND',
  INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS',
  IDEMPOTENCY_CONFLICT = 'IDEMPOTENCY_CONFLICT',
  UNBALANCED_TRANSACTION = 'UNBALANCED_TRANSACTION',
  CURRENCY_MISMATCH = 'CURRENCY_MISMATCH',
  LOCK_CONTENTION = 'LOCK_CONTENTION',
  TRANSPORT_TIMEOUT = 'TRANSPORT_TIMEOUT',
  TRANSPORT_UNAVAILABLE = 'TRANSPORT_UNAVAILABLE',
  DEADLINE_EXCEEDED = 'DEADLINE_EXCEEDED',
  INTERNAL = 'INTERNAL',
}

/**
 * Standard double-entry account classification. Balances are stored
 * credit-positive: a credit increases the balance, a debit decreases it.
 */
export enum LedgerAccountType {
  ASSET = 'ASSET',
  LIABILITY = 'LIABILITY',
  EQUITY = 'EQUITY',
  REVENUE = 'REVENUE',
  EXPENSE = 'EXPENSE',
}

export type LedgerDirection = 'DEBIT' | 'CREDIT';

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
  readonly direction: LedgerDirection;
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
  readonly reference: string;
  readonly currency: string;
  readonly createdAt: string;
  /** True when an identical request replayed an existing transaction. */
  readonly replayed?: boolean;
}

export interface CreateLedgerAccountRequest {
  readonly merchantId: string;
  readonly accountId: string;
  readonly currency: string;
  readonly type: LedgerAccountType;
  readonly name: string;
  /** Accounts that may go negative, e.g. a clearing or funding account. */
  readonly allowNegative?: boolean;
}

export interface LedgerAccount {
  readonly merchantId: string;
  readonly accountId: string;
  readonly currency: string;
  readonly type: LedgerAccountType;
  readonly name: string;
  readonly allowNegative: boolean;
  readonly balance: MinorUnits;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Transport-agnostic ledger client. `RestLedgerAdapter` and `GrpcLedgerAdapter`
 * implement it; consumers never depend on a concrete transport (Milestone 7).
 */
export interface ILedgerTransport {
  /** Idempotent account provisioning used before the first posting. */
  ensureAccount(request: CreateLedgerAccountRequest): Promise<LedgerAccount>;

  postTransaction(
    request: PostLedgerTransactionRequest,
  ): Promise<LedgerTransaction>;

  getBalance(
    merchantId: string,
    accountId: string,
    currency: string,
  ): Promise<MinorUnits>;
}
