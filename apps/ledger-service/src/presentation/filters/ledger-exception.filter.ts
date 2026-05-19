import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import { type LedgerErrorCode } from '@nexapay/contracts';

import { LedgerDomainError } from '../../domain/errors/ledger-domain.error';

const STATUS_BY_CODE: Record<LedgerErrorCode, number> = {
  INVALID_AMOUNT: 400,
  INVALID_REQUEST: 400,
  UNBALANCED_TRANSACTION: 400,
  CURRENCY_MISMATCH: 400,
  ACCOUNT_NOT_FOUND: 404,
  TRANSACTION_NOT_FOUND: 404,
  ACCOUNT_EXISTS: 409,
  IDEMPOTENCY_CONFLICT: 409,
  LOCK_CONTENTION: 409,
  INSUFFICIENT_FUNDS: 422,
  TRANSPORT_TIMEOUT: 503,
  TRANSPORT_UNAVAILABLE: 503,
  DEADLINE_EXCEEDED: 504,
  INTERNAL: 500,
};

interface ErrorBody {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string | string[];
  readonly timestamp: string;
  readonly path: string;
}

/** Maps ledger domain failures to stable HTTP codes for the internal API. */
@Catch()
export class LedgerExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(LedgerExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<{ url?: string }>();
    const path = request.url ?? '';

    if (exception instanceof LedgerDomainError) {
      const statusCode = STATUS_BY_CODE[exception.code];

      if (exception.code === 'LOCK_CONTENTION') {
        response.setHeader('Retry-After', '1');
      }

      this.write(response, {
        statusCode,
        code: exception.code,
        message: exception.message,
        timestamp: new Date().toISOString(),
        path,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const payload = exception.getResponse();
      const message =
        typeof payload === 'string'
          ? payload
          : extractHttpMessage(payload, exception.message);

      this.write(response, {
        statusCode,
        code: statusCode === 400 ? 'INVALID_REQUEST' : 'HTTP_ERROR',
        message,
        timestamp: new Date().toISOString(),
        path,
      });
      return;
    }

    this.logger.error(
      'Unhandled exception while processing ledger request',
      exception instanceof Error ? exception.stack : String(exception),
    );

    this.write(response, {
      statusCode: 500,
      code: 'INTERNAL',
      message: 'Internal ledger error',
      timestamp: new Date().toISOString(),
      path,
    });
  }

  private write(response: Response, body: ErrorBody): void {
    response.status(body.statusCode).json(body);
  }
}

function extractHttpMessage(
  payload: object,
  fallback: string,
): string | string[] {
  if ('message' in payload) {
    const message = (payload as { message?: unknown }).message;

    if (typeof message === 'string') {
      return message;
    }

    if (Array.isArray(message)) {
      return message.filter((item): item is string => typeof item === 'string');
    }
  }

  return fallback;
}
