import type { Request } from 'express';

import type { ApiKeyEnvironment, AuthMethod, Role } from '@nexapay/contracts';

export interface UserPrincipal {
  readonly kind: 'user';
  readonly userId: string;
  readonly merchantId: string;
  readonly role: Role;
  readonly sessionId: string;
  readonly accessTokenJti: string;
  readonly amr: readonly AuthMethod[];
  readonly twoFactorVerifiedAt?: number;
  readonly twoFactorEnabled: boolean;
}

export interface ApiKeyPrincipal {
  readonly kind: 'apiKey';
  readonly merchantId: string;
  readonly apiKeyId: string;
  readonly environment: ApiKeyEnvironment;
  readonly scopes: readonly string[];
}

export type Principal = UserPrincipal | ApiKeyPrincipal;

export interface AuthenticatedRequest extends Request {
  auth?: Principal;
}

export function getPrincipal(request: Request): Principal | undefined {
  return (request as AuthenticatedRequest).auth;
}

export function setPrincipal(request: Request, principal: Principal): void {
  (request as AuthenticatedRequest).auth = principal;
}
