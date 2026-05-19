import { status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';

import { LedgerErrorCode } from '@nexapay/contracts';

import { LedgerDomainError } from '../../domain/errors/ledger-domain.error';

const GRPC_STATUS_BY_CODE: Record<LedgerErrorCode, number> = {
  INVALID_AMOUNT: status.INVALID_ARGUMENT,
  INVALID_REQUEST: status.INVALID_ARGUMENT,
  UNBALANCED_TRANSACTION: status.INVALID_ARGUMENT,
  CURRENCY_MISMATCH: status.INVALID_ARGUMENT,
  ACCOUNT_NOT_FOUND: status.NOT_FOUND,
  TRANSACTION_NOT_FOUND: status.NOT_FOUND,
  ACCOUNT_EXISTS: status.ALREADY_EXISTS,
  INSUFFICIENT_FUNDS: status.FAILED_PRECONDITION,
  IDEMPOTENCY_CONFLICT: status.ABORTED,
  LOCK_CONTENTION: status.RESOURCE_EXHAUSTED,
  TRANSPORT_TIMEOUT: status.DEADLINE_EXCEEDED,
  DEADLINE_EXCEEDED: status.DEADLINE_EXCEEDED,
  TRANSPORT_UNAVAILABLE: status.UNAVAILABLE,
  INTERNAL: status.INTERNAL,
};

/**
 * gRPC has no room for a custom error code in the status enum, so the stable
 * ledger code travels JSON-encoded in the status details. The gateway adapter
 * decodes it and re-creates the same `LedgerTransportError` it would get over
 * REST.
 */
export function toRpcException(error: unknown): RpcException {
  if (error instanceof LedgerDomainError) {
    return new RpcException({
      code: GRPC_STATUS_BY_CODE[error.code],
      message: JSON.stringify({
        code: error.code,
        message: error.message,
      }),
    });
  }

  return new RpcException({
    code: status.INTERNAL,
    message: JSON.stringify({
      code: LedgerErrorCode.INTERNAL,
      message: 'Internal ledger error',
    }),
  });
}
