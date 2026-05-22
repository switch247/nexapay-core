export type WorkerErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'SETTLEMENT_REJECTED'
  | 'SETTLEMENT_UNAVAILABLE'
  | 'EVENT_INVALID';

/**
 * Base type for expected failures in the asynchronous pipeline. `retryable`
 * decides whether the consumer should redeliver the message (and whether the
 * HTTP surface answers 503 with `Retry-After`) or park it in the dead-letter
 * state.
 */
export class WorkerError extends Error {
  constructor(
    readonly code: WorkerErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends WorkerError {
  constructor(message: string) {
    super('VALIDATION_ERROR', message);
  }
}

export class NotFoundError extends WorkerError {
  constructor(message = 'Resource not found') {
    super('NOT_FOUND', message);
  }
}

export class ConflictError extends WorkerError {
  constructor(message: string) {
    super('CONFLICT', message);
  }
}

/**
 * A settlement could not be completed. The `failureCode` is stable and stored
 * on the settlement row; `retryable` separates transient bank/ledger failures
 * from business rejections such as a missing payout account.
 */
export class SettlementError extends WorkerError {
  constructor(
    readonly failureCode: string,
    message: string,
    retryable: boolean,
  ) {
    super(
      retryable ? 'SETTLEMENT_UNAVAILABLE' : 'SETTLEMENT_REJECTED',
      message,
      retryable,
    );
  }
}

export class InvalidEventError extends WorkerError {
  constructor(message: string) {
    super('EVENT_INVALID', message);
  }
}

/**
 * Transport adapters use this to decide between redelivery and the
 * dead-letter topic: only transient failures are worth retrying.
 */
export function isRetryableWorkerError(error: unknown): boolean {
  return error instanceof WorkerError && error.retryable;
}
