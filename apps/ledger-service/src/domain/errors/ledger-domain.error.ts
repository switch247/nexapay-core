import { LedgerErrorCode } from '@nexapay/contracts';

/**
 * Typed ledger failure. The presentation layer maps `code` to HTTP/gRPC status
 * and the transport adapters preserve it end to end.
 */
export class LedgerDomainError extends Error {
  constructor(
    readonly code: LedgerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidAmountError extends LedgerDomainError {
  constructor(message: string) {
    super(LedgerErrorCode.INVALID_AMOUNT, message);
  }
}

export class InvalidLedgerRequestError extends LedgerDomainError {
  constructor(message: string) {
    super(LedgerErrorCode.INVALID_REQUEST, message);
  }
}

export class AccountNotFoundError extends LedgerDomainError {
  constructor(accountId: string) {
    super(LedgerErrorCode.ACCOUNT_NOT_FOUND, `Account not found: ${accountId}`);
  }
}

export class AccountExistsError extends LedgerDomainError {
  constructor(accountId: string) {
    super(
      LedgerErrorCode.ACCOUNT_EXISTS,
      `Account already exists: ${accountId}`,
    );
  }
}

export class TransactionNotFoundError extends LedgerDomainError {
  constructor(transactionId: string) {
    super(
      LedgerErrorCode.TRANSACTION_NOT_FOUND,
      `Transaction not found: ${transactionId}`,
    );
  }
}

export class InsufficientFundsError extends LedgerDomainError {
  constructor(accountId: string) {
    super(
      LedgerErrorCode.INSUFFICIENT_FUNDS,
      `Insufficient funds in account ${accountId}`,
    );
  }
}

export class IdempotencyConflictError extends LedgerDomainError {
  constructor(idempotencyKey: string) {
    super(
      LedgerErrorCode.IDEMPOTENCY_CONFLICT,
      `Idempotency key ${idempotencyKey} was already used with a different payload`,
    );
  }
}

export class UnbalancedTransactionError extends LedgerDomainError {
  constructor(debits: string, credits: string) {
    super(
      LedgerErrorCode.UNBALANCED_TRANSACTION,
      `Debits (${debits}) and credits (${credits}) must be equal`,
    );
  }
}

export class CurrencyMismatchError extends LedgerDomainError {
  constructor(expected: string, actual: string) {
    super(
      LedgerErrorCode.CURRENCY_MISMATCH,
      `Expected currency ${expected} but received ${actual}`,
    );
  }
}

export class LedgerLockContentionError extends LedgerDomainError {
  constructor() {
    super(
      LedgerErrorCode.LOCK_CONTENTION,
      'The ledger row is locked by a concurrent transaction; retry',
    );
  }
}
