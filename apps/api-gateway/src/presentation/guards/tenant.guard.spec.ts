import { Role } from '@nexapay/contracts';

import { ForbiddenError } from '../../domain/errors/domain-error';
import type { Principal } from '../http/principal';
import { createExecutionContext } from '../../../test/support/execution-context';
import { TenantGuard } from './tenant.guard';

function principal(role: Role, merchantId = 'merchant-1'): Principal {
  return role === Role.ADMIN
    ? {
        kind: 'user',
        userId: 'admin-1',
        merchantId: 'platform',
        role: Role.ADMIN,
        sessionId: 'session-1',
        accessTokenJti: 'jti-1',
        amr: ['pwd', 'totp'],
        twoFactorEnabled: true,
      }
    : {
        kind: 'user',
        userId: 'user-1',
        merchantId,
        role,
        sessionId: 'session-1',
        accessTokenJti: 'jti-1',
        amr: ['pwd'],
        twoFactorEnabled: false,
      };
}

function request(auth: Principal | undefined, merchantId?: string) {
  return {
    ...(auth !== undefined ? { auth } : {}),
    params: merchantId === undefined ? {} : { merchantId },
  };
}

const guard = new TenantGuard();

describe('TenantGuard', () => {
  it('passes when the route has no tenant parameter', () => {
    expect(
      guard.canActivate(
        createExecutionContext(request(principal(Role.MERCHANT_OWNER))),
      ),
    ).toBe(true);
  });

  it('passes for the owning merchant', () => {
    expect(
      guard.canActivate(
        createExecutionContext(
          request(principal(Role.MERCHANT_OWNER), 'merchant-1'),
        ),
      ),
    ).toBe(true);
  });

  it('rejects a token scoped to another merchant', () => {
    expect(() =>
      guard.canActivate(
        createExecutionContext(
          request(principal(Role.MERCHANT_OWNER, 'merchant-1'), 'merchant-2'),
        ),
      ),
    ).toThrow(ForbiddenError);
  });

  it('lets platform admins cross tenants', () => {
    expect(
      guard.canActivate(
        createExecutionContext(request(principal(Role.ADMIN), 'merchant-2')),
      ),
    ).toBe(true);
  });

  it('rejects API keys scoped to another merchant', () => {
    const apiKey = {
      kind: 'apiKey',
      merchantId: 'merchant-1',
      apiKeyId: 'key-1',
      environment: 'TEST',
      scopes: [],
    } as unknown as Principal;

    expect(() =>
      guard.canActivate(createExecutionContext(request(apiKey, 'merchant-2'))),
    ).toThrow(ForbiddenError);
  });
});
