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
  type DomainErrorCode,
} from '../../domain/errors/domain-error';

const STATUS_BY_CODE: Record<DomainErrorCode, number> = {
  VALIDATION_ERROR: 400,
  CONFLICT: 409,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  MFA_REQUIRED: 403,
  MFA_ENROLLMENT_REQUIRED: 403,
  NOT_FOUND: 404,
  TOKEN_REUSE_DETECTED: 401,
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
