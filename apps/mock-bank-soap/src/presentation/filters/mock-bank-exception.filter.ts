import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import { type BankErrorCode } from '@nexapay/contracts';

import { ValidationError } from '../../application/validation.error';
import { BankSimulationError } from '../../domain/bank-simulator';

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

interface ErrorBody {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string | string[];
  readonly timestamp: string;
  readonly path: string;
}

/** Maps simulator/control failures to stable codes for the control API. */
@Catch()
export class MockBankExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(MockBankExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<{ url?: string }>();
    const path = request.url ?? '';

    if (exception instanceof BankSimulationError) {
      this.write(response, {
        statusCode: STATUS_BY_CODE[exception.code],
        code: exception.code,
        message: exception.message,
        timestamp: new Date().toISOString(),
        path,
      });
      return;
    }

    if (exception instanceof ValidationError) {
      this.write(response, {
        statusCode: 400,
        code: 'INVALID_REQUEST',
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
      'Unhandled exception while processing mock bank request',
      exception instanceof Error ? exception.stack : String(exception),
    );

    this.write(response, {
      statusCode: 500,
      code: 'INTERNAL',
      message: 'Internal mock bank error',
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
