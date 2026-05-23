export const MERCHANT_REPOSITORY = Symbol('MERCHANT_REPOSITORY');
export const USER_REPOSITORY = Symbol('USER_REPOSITORY');
export const SESSION_REPOSITORY = Symbol('SESSION_REPOSITORY');
export const API_KEY_REPOSITORY = Symbol('API_KEY_REPOSITORY');

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');
export const TOKEN_ISSUER = Symbol('TOKEN_ISSUER');
export const REFRESH_TOKEN_SERVICE = Symbol('REFRESH_TOKEN_SERVICE');
export const API_KEY_HASHER = Symbol('API_KEY_HASHER');
export const SECRET_CIPHER = Symbol('SECRET_CIPHER');
export const PII_PROTECTOR = Symbol('PII_PROTECTOR');
export const TOTP_SERVICE = Symbol('TOTP_SERVICE');
export const REVOCATION_STORE = Symbol('REVOCATION_STORE');
export const SINGLE_USE_STORE = Symbol('SINGLE_USE_STORE');
export const RATE_LIMITER = Symbol('RATE_LIMITER');
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');
export const LEDGER_TRANSPORT = Symbol('LEDGER_TRANSPORT');
export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');
export const OUTBOX_REPOSITORY = Symbol('OUTBOX_REPOSITORY');
export const PAYMENT_EVENT_PUBLISHER = Symbol('PAYMENT_EVENT_PUBLISHER');
export const FEE_POLICY = Symbol('FEE_POLICY');
export const CLOCK = Symbol('CLOCK');
export const WORKER_WEBHOOK_CLIENT = Symbol('WORKER_WEBHOOK_CLIENT');
export const SANDBOX_SIMULATOR = Symbol('SANDBOX_SIMULATOR');

export interface Clock {
  now(): Date;
}
