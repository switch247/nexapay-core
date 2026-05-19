export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'MFA_REQUIRED'
  | 'MFA_ENROLLMENT_REQUIRED'
  | 'RATE_LIMITED'
  | 'TOKEN_REUSE_DETECTED';

/**
 * Base type for expected, typed failures. Presentation maps `code` to an HTTP
 * status; anything else that escapes is treated as an internal error.
 */
export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super('VALIDATION_ERROR', message);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super('CONFLICT', message);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Invalid credentials') {
    super('UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends DomainError {
  constructor(
    message = 'You are not allowed to perform this action',
    code: DomainErrorCode = 'FORBIDDEN',
  ) {
    super(code, message);
  }
}

export class NotFoundError extends DomainError {
  constructor(message = 'Resource not found') {
    super('NOT_FOUND', message);
  }
}

export class TokenReuseDetectedError extends DomainError {
  constructor() {
    super(
      'TOKEN_REUSE_DETECTED',
      'Refresh token reuse detected; all sessions in this family were revoked',
    );
  }
}

export class RateLimitExceededError extends DomainError {
  constructor(readonly retryAfterSeconds: number) {
    super(
      'RATE_LIMITED',
      'Too many requests; retry after the period indicated by Retry-After',
    );
  }
}

export const MFA_REQUIRED_MESSAGE =
  'Two-factor authentication is required for this operation';
export const MFA_ENROLLMENT_REQUIRED_MESSAGE =
  'Enable two-factor authentication before performing this operation';
