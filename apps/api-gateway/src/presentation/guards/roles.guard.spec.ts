import type { Reflector } from '@nestjs/core';
import { Role } from '@nexapay/contracts';

import {
  ForbiddenError,
  UnauthorizedError,
} from '../../domain/errors/domain-error';
import type { Principal } from '../http/principal';
import { createExecutionContext } from '../../../test/support/execution-context';
import { RolesGuard } from './roles.guard';

function reflectorReturning(roles: Role[] | undefined): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(roles),
  } as unknown as Reflector;
}

function requestWith(principal?: Principal): Record<string, unknown> {
  return principal === undefined ? {} : { auth: principal };
}

const OWNER: Principal = {
  kind: 'user',
  userId: 'user-1',
  merchantId: 'merchant-1',
  role: Role.MERCHANT_OWNER,
  sessionId: 'session-1',
  accessTokenJti: 'jti-1',
  amr: ['pwd'],
  twoFactorEnabled: false,
};

describe('RolesGuard', () => {
  it('allows routes without an explicit role list', () => {
    const guard = new RolesGuard(reflectorReturning(undefined));

    expect(guard.canActivate(createExecutionContext({}))).toBe(true);
  });

  it('allows a user whose role is listed', () => {
    const guard = new RolesGuard(
      reflectorReturning([Role.MERCHANT_OWNER, Role.ADMIN]),
    );

    expect(guard.canActivate(createExecutionContext(requestWith(OWNER)))).toBe(
      true,
    );
  });

  it('rejects a user whose role is not listed', () => {
    const guard = new RolesGuard(reflectorReturning([Role.ADMIN]));

    expect(() =>
      guard.canActivate(createExecutionContext(requestWith(OWNER))),
    ).toThrow(ForbiddenError);
  });

  it('rejects API keys on user-only routes', () => {
    const guard = new RolesGuard(reflectorReturning([Role.MERCHANT_OWNER]));
    const apiKey: Principal = {
      kind: 'apiKey',
      merchantId: 'merchant-1',
      apiKeyId: 'key-1',
      environment: 'TEST',
      scopes: [],
    } as unknown as Principal;

    expect(() =>
      guard.canActivate(createExecutionContext(requestWith(apiKey))),
    ).toThrow(ForbiddenError);
  });

  it('rejects unauthenticated requests', () => {
    const guard = new RolesGuard(reflectorReturning([Role.ADMIN]));

    expect(() => guard.canActivate(createExecutionContext({}))).toThrow(
      UnauthorizedError,
    );
  });
});
