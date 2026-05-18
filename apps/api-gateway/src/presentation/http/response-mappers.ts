import type {
  ApiKeyEnvironment,
  ApiKeyStatus,
  AuthMethod,
  Role,
} from '@nexapay/contracts';

import type { ApiKey } from '../../domain/entities/api-key.entity';
import type { Merchant } from '../../domain/entities/merchant.entity';
import type { User } from '../../domain/entities/user.entity';
import type { IssuedSession } from '../../application/services/session-issuer.service';

export interface PublicUser {
  readonly userId: string;
  readonly merchantId: string;
  readonly email: string;
  readonly role: Role;
  readonly twoFactorEnabled: boolean;
  readonly lastLoginAt?: string;
}

export interface AuthResponse {
  readonly accessToken: string;
  readonly tokenType: 'Bearer';
  readonly expiresIn: number;
  readonly user: PublicUser;
}

export interface TwoFactorChallengeResponse {
  readonly mfaRequired: true;
  readonly challengeToken: string;
  readonly challengeExpiresAt: string;
}

export interface ProfileResponse {
  readonly user: PublicUser;
  readonly merchant: {
    readonly merchantId: string;
    readonly businessName: string;
    readonly status: string;
    readonly createdAt: string;
  } | null;
}

export interface ApiKeyResponse {
  readonly apiKeyId: string;
  readonly name: string;
  readonly environment: ApiKeyEnvironment;
  readonly prefix: string;
  readonly lastFour: string;
  readonly masked: string;
  readonly status: ApiKeyStatus;
  readonly scopes: readonly string[];
  readonly createdAt: string;
  readonly lastUsedAt?: string;
  readonly revokedAt?: string;
  /** Present only in create/rotate responses. */
  readonly secret?: string;
}

export interface MerchantSummaryResponse {
  readonly merchantId: string;
  readonly businessName: string;
  readonly email: string;
  readonly status: string;
  readonly createdAt: string;
}

export function toPublicUser(user: User): PublicUser {
  return {
    userId: user.userId,
    merchantId: user.merchantId,
    email: user.email,
    role: user.role,
    twoFactorEnabled: user.hasTwoFactorEnabled(),
    ...(user.lastLoginAt !== undefined
      ? { lastLoginAt: user.lastLoginAt.toISOString() }
      : {}),
  };
}

export function toAuthResponse(
  session: IssuedSession,
  user: User,
): AuthResponse {
  return {
    accessToken: session.accessToken,
    tokenType: 'Bearer',
    expiresIn: session.accessTokenExpiresInSeconds,
    user: toPublicUser(user),
  };
}

export function toProfileResponse(input: {
  user: User;
  merchant: Merchant | null;
}): ProfileResponse {
  return {
    user: toPublicUser(input.user),
    merchant:
      input.merchant === null
        ? null
        : {
            merchantId: input.merchant.merchantId,
            businessName: input.merchant.businessName,
            status: input.merchant.status,
            createdAt: input.merchant.createdAt.toISOString(),
          },
  };
}

export function toApiKeyResponse(
  apiKey: ApiKey,
  secret?: string,
): ApiKeyResponse {
  return {
    apiKeyId: apiKey.apiKeyId,
    name: apiKey.name,
    environment: apiKey.environment,
    prefix: apiKey.keyPrefix,
    lastFour: apiKey.lastFour,
    masked: apiKey.maskedValue(),
    status: apiKey.status,
    scopes: apiKey.scopes,
    createdAt: apiKey.createdAt.toISOString(),
    ...(apiKey.lastUsedAt !== undefined
      ? { lastUsedAt: apiKey.lastUsedAt.toISOString() }
      : {}),
    ...(apiKey.revokedAt !== undefined
      ? { revokedAt: apiKey.revokedAt.toISOString() }
      : {}),
    ...(secret !== undefined ? { secret } : {}),
  };
}

export function toMerchantSummary(merchant: Merchant): MerchantSummaryResponse {
  return {
    merchantId: merchant.merchantId,
    businessName: merchant.businessName,
    email: merchant.email,
    status: merchant.status,
    createdAt: merchant.createdAt.toISOString(),
  };
}

export interface AuthMethodSummary {
  readonly amr: readonly AuthMethod[];
}
