import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  DomainError,
  RateLimitExceededError,
  type DomainErrorCode,
} from '../../domain/errors/domain-error';

const STATUS_BY_CODE: Record<DomainErrorCode, number> = {
  VALIDATION_ERROR: 400,
  CONFLICT: 409,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  MFA_REQUIRED: 403,
  MFA_ENROLLMENT_REQUIRED: 403,
  RATE_LIMITED: 429,
  NOT_FOUND: 404,
  TOKEN_REUSE_DETECTED: 401,
  PAYMENT_FAILED: 422,
  LEDGER_UNAVAILABLE: 503,
  UPSTREAM_UNAVAILABLE: 503,
};

interface ErrorBody {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string | string[];
  readonly timestamp: string;
  readonly path: string;
}

/**
 * Maps typed domain failures to stable API error codes. Unknown errors are
 * logged and flattened to a generic 500 so internals never leak to clients.
 */
@Catch()
export class DomainExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DomainExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<{ url?: string }>();
    const path = request.url ?? '';

    if (exception instanceof DomainError) {
      const statusCode = STATUS_BY_CODE[exception.code];

      if (exception instanceof RateLimitExceededError) {
        response.setHeader('Retry-After', String(exception.retryAfterSeconds));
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
        code: statusCode === 400 ? 'VALIDATION_ERROR' : 'HTTP_ERROR',
        message,
        timestamp: new Date().toISOString(),
        path,
      });
      return;
    }

    // Middleware errors (body-parser, CORS) are http-errors instances rather
    // than Nest HttpExceptions. Preserve their 4xx status instead of masking a
    // client mistake as a server failure.
    const middlewareStatus = statusFromError(exception);
    if (middlewareStatus !== undefined && middlewareStatus < 500) {
      this.write(response, {
        statusCode: middlewareStatus,
        code: CODE_BY_STATUS[middlewareStatus] ?? 'HTTP_ERROR',
        message: messageForStatus(middlewareStatus, exception),
        timestamp: new Date().toISOString(),
        path,
      });
      return;
    }

    this.logger.error(
      'Unhandled exception while processing request',
      exception instanceof Error ? exception.stack : String(exception),
    );

    this.write(response, {
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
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

/** Stable machine codes for middleware-level HTTP failures. */
const CODE_BY_STATUS: Readonly<Record<number, string>> = {
  400: 'VALIDATION_ERROR',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
};

function statusFromError(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) {
    return undefined;
  }

  const candidate = exception as { status?: unknown; statusCode?: unknown };
  const status = candidate.statusCode ?? candidate.status;

  return typeof status === 'number' && status >= 400 && status <= 599
    ? status
    : undefined;
}

function messageForStatus(status: number, exception: unknown): string {
  if (status === 413) {
    return 'Request body is too large';
  }

  return exception instanceof Error && exception.message.length > 0
    ? exception.message
    : 'Request could not be processed';
}
