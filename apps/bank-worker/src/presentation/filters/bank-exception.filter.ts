import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  BankErrorCode,
  BankGatewayError,
  isRetryableBankError,
} from '@nexapay/contracts';

import {
  WorkerError,
  type WorkerErrorCode,
} from '../../domain/errors/worker-error';

const STATUS_BY_CODE: Record<BankErrorCode, number> = {
  INVALID_REQUEST: 400,
  INVALID_ACCOUNT: 404,
  ACCOUNT_BLOCKED: 409,
  INSUFFICIENT_FUNDS: 422,
  CURRENCY_MISMATCH: 409,
  DUPLICATE_REFERENCE: 409,
  TRANSFER_NOT_FOUND: 404,
  UPSTREAM_FAULT: 502,
  TIMEOUT: 503,
  UNAVAILABLE: 503,
  MALFORMED_RESPONSE: 502,
  INTERNAL: 500,
};

const STATUS_BY_WORKER_CODE: Record<WorkerErrorCode, number> = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SETTLEMENT_REJECTED: 422,
  SETTLEMENT_UNAVAILABLE: 503,
  EVENT_INVALID: 400,
};

interface ErrorBody {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string | string[];
  readonly timestamp: string;
  readonly path: string;
}

/**
 * Maps typed bank failures to stable HTTP codes. Transient failures are
 * retryable by the caller; business rejections never are.
 */
@Catch()
export class BankExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(BankExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<{ url?: string }>();
    const path = request.url ?? '';

    if (exception instanceof BankGatewayError) {
      const statusCode = STATUS_BY_CODE[exception.code];

      if (isRetryableBankError(exception.code)) {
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

    if (exception instanceof WorkerError) {
      const statusCode = STATUS_BY_WORKER_CODE[exception.code];

      if (exception.retryable) {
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
      'Unhandled exception while processing bank request',
      exception instanceof Error ? exception.stack : String(exception),
    );

    this.write(response, {
      statusCode: 500,
      code: 'INTERNAL',
      message: 'Internal bank worker error',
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
