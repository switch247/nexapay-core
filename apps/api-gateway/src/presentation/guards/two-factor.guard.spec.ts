import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import { Role } from '@nexapay/contracts';
import type { Env } from '@nexapay/common';

import {
  ForbiddenError,
  MFA_ENROLLMENT_REQUIRED_MESSAGE,
} from '../../domain/errors/domain-error';
import type { Principal } from '../http/principal';
import { createExecutionContext } from '../../../test/support/execution-context';
import { TwoFactorGuard } from './two-factor.guard';

function reflectorReturning(required: boolean | undefined): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(required),
  } as unknown as Reflector;
}

function createGuard(ttlSeconds = 300): TwoFactorGuard {
  const config = {
    get: () => ttlSeconds,
  } as unknown as ConfigService<Env, true>;

  return new TwoFactorGuard(reflectorReturning(true), config);
}

function userPrincipal(overrides: Partial<Principal> = {}): Principal {
  return {
    kind: 'user',
    userId: 'user-1',
    merchantId: 'merchant-1',
    role: Role.MERCHANT_OWNER,
    sessionId: 'session-1',
    accessTokenJti: 'jti-1',
    amr: ['pwd', 'totp'],
    twoFactorEnabled: true,
    twoFactorVerifiedAt: Math.floor(Date.now() / 1_000),
    ...overrides,
  } as Principal;
}

describe('TwoFactorGuard', () => {
  it('passes routes that do not require a second factor', () => {
    const guard = new TwoFactorGuard(reflectorReturning(undefined), {
      get: () => 300,
    } as unknown as ConfigService<Env, true>);

    expect(guard.canActivate(createExecutionContext({}))).toBe(true);
  });

  it('returns the enrollment error for users without a second factor', () => {
    const guard = createGuard();

    expect(() =>
      guard.canActivate(
        createExecutionContext({
          auth: userPrincipal({
            amr: ['pwd'],
            twoFactorEnabled: false,
            twoFactorVerifiedAt: undefined,
          }),
        }),
      ),
    ).toThrow(MFA_ENROLLMENT_REQUIRED_MESSAGE);
  });

  it('requires a TOTP step-up on an already enrolled account', () => {
    const guard = createGuard();

    expect(() =>
      guard.canActivate(
        createExecutionContext({
          auth: userPrincipal({ amr: ['pwd'], twoFactorVerifiedAt: undefined }),
        }),
      ),
    ).toThrow(ForbiddenError);
  });

  it('rejects a stale step-up', () => {
    const guard = createGuard(300);

    expect(() =>
      guard.canActivate(
        createExecutionContext({
          auth: userPrincipal({
            twoFactorVerifiedAt: Math.floor(Date.now() / 1_000) - 400,
          }),
        }),
      ),
    ).toThrow(ForbiddenError);
  });

  it('accepts a fresh TOTP step-up', () => {
    const guard = createGuard(300);

    expect(
      guard.canActivate(createExecutionContext({ auth: userPrincipal() })),
    ).toBe(true);
  });

  it('rejects API-key principals on step-up routes', () => {
    const guard = createGuard();
    const apiKey = {
      kind: 'apiKey',
      merchantId: 'merchant-1',
      apiKeyId: 'key-1',
      environment: 'TEST',
      scopes: [],
    } as unknown as Principal;

    expect(() =>
      guard.canActivate(createExecutionContext({ auth: apiKey })),
    ).toThrow(ForbiddenError);
  });
});
