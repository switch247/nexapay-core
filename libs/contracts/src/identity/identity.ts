/**
 * Platform roles. Kept in the shared contracts library because both the edge
 * API and the workers reason about the same authorization model.
 */
export enum Role {
  ADMIN = 'ADMIN',
  MERCHANT_OWNER = 'MERCHANT_OWNER',
  DEVELOPER = 'DEVELOPER',
}

export enum AccountStatus {
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
}

export enum ApiKeyEnvironment {
  TEST = 'TEST',
  LIVE = 'LIVE',
}

export enum ApiKeyStatus {
  ACTIVE = 'ACTIVE',
  ROTATED = 'ROTATED',
  REVOKED = 'REVOKED',
}

/** Authentication methods recorded in the access token `amr` claim. */
export type AuthMethod = 'pwd' | 'totp';
