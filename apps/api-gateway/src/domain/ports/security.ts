import type { AuthMethod, Role } from '@nexapay/contracts';

export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(plain: string, hash: string): Promise<boolean>;
  /** Constant-work comparison used for unknown accounts (timing equalisation). */
  verifyDummy(plain: string): Promise<void>;
}

export interface AccessTokenClaims {
  readonly sub: string;
  readonly mid: string;
  readonly role: Role;
  /** Session id, so logout and audit can correlate the token. */
  readonly sid: string;
  readonly jti: string;
  readonly amr: readonly AuthMethod[];
  /** Unix seconds of the last successful TOTP verification. */
  readonly tfaAt?: number;
}

export interface IssuedAccessToken {
  readonly token: string;
  readonly jti: string;
  readonly expiresAt: Date;
}

export interface TokenIssuer {
  issueAccess(
    claims: Omit<AccessTokenClaims, 'jti'>,
    ttlSeconds: number,
  ): Promise<IssuedAccessToken>;
  verifyAccess(token: string): Promise<AccessTokenClaims>;
  issueMfaChallenge(input: {
    userId: string;
    merchantId: string;
  }): Promise<{ token: string; jti: string; expiresAt: Date }>;
  verifyMfaChallenge(
    token: string,
  ): Promise<{ userId: string; merchantId: string; jti: string }>;
}

export interface RefreshTokenService {
  generate(): { token: string; hash: string };
  hash(token: string): string;
}

export interface ApiKeyHasher {
  hash(secret: string): string;
}

export interface SecretCipher {
  encrypt(plain: string): string;
  decrypt(payload: string): string;
}

/**
 * Encrypts sensitive payloads at rest while keeping equality lookups possible:
 * the ciphertext is randomised, and a keyed blind index is stored alongside it
 * for unique constraints and `findByEmail`-style queries.
 */
export interface PiiProtector {
  encrypt(plain: string): string;
  decrypt(envelope: string): string;
  /** Deterministic keyed digest of an already-normalised value. */
  blindIndex(normalised: string): string;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt: Date;
  readonly retryAfterSeconds: number;
}

export interface RateLimitRequest {
  readonly key: string;
  readonly points: number;
  readonly windowSeconds: number;
}

/** Distributed fixed-window counter shared by every gateway replica. */
export interface RateLimiter {
  consume(request: RateLimitRequest): Promise<RateLimitDecision>;
}

export interface TotpService {
  generateSecret(): string;
  buildOtpAuthUrl(secret: string, accountName: string): string;
  verify(secret: string, code: string): boolean;
  /** Test/ops helper: current valid code for a secret. */
  generateCode(secret: string): string;
}

export interface RevocationStore {
  revoke(jti: string, ttlSeconds: number): Promise<void>;
  isRevoked(jti: string): Promise<boolean>;
}

/** Atomic first-use check used for TOTP codes and MFA challenge tokens. */
export interface SingleUseStore {
  /** Returns true when this is the first use within the TTL window. */
  consume(key: string, ttlSeconds: number): Promise<boolean>;
}
