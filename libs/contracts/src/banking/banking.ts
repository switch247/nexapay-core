import type { MinorUnits } from '../ledger/ledger-transport.interface';

/**
 * Provider-neutral bank contract. The SOAP adapter in `bank-worker` is one
 * implementation; a real bank (or a second simulator) can be swapped in
 * without touching the application layer.
 *
 * Amounts are integer strings of minor units, exactly like the ledger, so a
 * legacy XML bank can never force a float through the system.
 */
export enum BankErrorCode {
  INVALID_REQUEST = 'INVALID_REQUEST',
  INVALID_ACCOUNT = 'INVALID_ACCOUNT',
  ACCOUNT_BLOCKED = 'ACCOUNT_BLOCKED',
  INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS',
  CURRENCY_MISMATCH = 'CURRENCY_MISMATCH',
  DUPLICATE_REFERENCE = 'DUPLICATE_REFERENCE',
  TRANSFER_NOT_FOUND = 'TRANSFER_NOT_FOUND',
  UPSTREAM_FAULT = 'UPSTREAM_FAULT',
  TIMEOUT = 'TIMEOUT',
  UNAVAILABLE = 'UNAVAILABLE',
  MALFORMED_RESPONSE = 'MALFORMED_RESPONSE',
  INTERNAL = 'INTERNAL',
}

export enum BankAccountStatus {
  ACTIVE = 'ACTIVE',
  BLOCKED = 'BLOCKED',
}

export enum BankTransferStatus {
  COMPLETED = 'COMPLETED',
  PENDING = 'PENDING',
  FAILED = 'FAILED',
}

export interface BankAccount {
  readonly accountNumber: string;
  readonly accountName: string;
  readonly currency: string;
  readonly balance: MinorUnits;
  readonly status: BankAccountStatus;
}

export interface BankTransferRequest {
  /** Client-generated idempotency key for the transfer. */
  readonly transferId: string;
  readonly debitAccount: string;
  readonly creditAccount: string;
  readonly amount: MinorUnits;
  readonly currency: string;
  readonly reference: string;
}

export interface BankTransfer {
  readonly transferId: string;
  readonly bankReference: string;
  readonly status: BankTransferStatus;
  readonly amount: MinorUnits;
  readonly currency: string;
  readonly createdAt: string;
  readonly replayed: boolean;
}

export interface IBankGateway {
  getAccount(accountNumber: string): Promise<BankAccount>;
  submitTransfer(request: BankTransferRequest): Promise<BankTransfer>;
  getTransferStatus(transferId: string): Promise<BankTransfer>;
}

/**
 * Typed bank failure. `code` is stable across transports; the SOAP adapter
 * restores it from the faultcode and the worker's HTTP surface maps it to a
 * status without leaking XML details.
 */
export class BankGatewayError extends Error {
  readonly cause?: unknown;

  constructor(
    readonly code: BankErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message);
    this.name = 'BankGatewayError';
    this.cause = options?.cause;
  }
}

/** Transient failures are worth retrying; business rejections are not. */
export function isRetryableBankError(code: BankErrorCode): boolean {
  return (
    code === BankErrorCode.TIMEOUT ||
    code === BankErrorCode.UNAVAILABLE ||
    code === BankErrorCode.UPSTREAM_FAULT
  );
}
