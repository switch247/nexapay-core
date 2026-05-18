import type { Reflector } from '@nestjs/core';
import { AccountStatus, Role } from '@nexapay/contracts';

import { User } from '../../domain/entities/user.entity';
import { UnauthorizedError } from '../../domain/errors/domain-error';
import type { RevocationStore, TokenIssuer } from '../../domain/ports/security';
import type { UserRepository } from '../../domain/ports/repositories';
import { createExecutionContext } from '../../../test/support/execution-context';
import { JwtAuthGuard } from './jwt-auth.guard';

function reflectorReturning(isPublic: boolean): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(isPublic),
  } as unknown as Reflector;
}

function createUser(
  overrides: { merchantId?: string; status?: AccountStatus } = {},
): User {
  return User.rehydrate({
    userId: 'user-1',
    merchantId: overrides.merchantId ?? 'merchant-1',
    email: 'owner@example.com',
    passwordHash: 'hash',
    role: Role.MERCHANT_OWNER,
    status: overrides.status ?? AccountStatus.ACTIVE,
    twoFactor: {
      enabled: true,
      secretEncrypted: 'enc',
      confirmedAt: new Date(),
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function createGuard(
  options: {
    isPublic?: boolean;
    user?: User | null;
    revoked?: boolean;
  } = {},
) {
  const tokens: TokenIssuer = {
    issueAccess: jest.fn(),
    verifyAccess: jest.fn().mockResolvedValue({
      sub: 'user-1',
      mid: 'merchant-1',
      role: Role.MERCHANT_OWNER,
      sid: 'session-1',
      jti: 'jti-1',
      amr: ['pwd', 'totp'],
      tfaAt: 1_767_225_600,
    }),
    issueMfaChallenge: jest.fn(),
    verifyMfaChallenge: jest.fn(),
  } as unknown as TokenIssuer;

  const revocations: RevocationStore = {
    revoke: jest.fn(),
    isRevoked: jest.fn().mockResolvedValue(options.revoked ?? false),
  };

  const users = {
    create: jest.fn(),
    save: jest.fn(),
    findByEmail: jest.fn(),
    findById: jest
      .fn()
      .mockResolvedValue(
        options.user === undefined ? createUser() : options.user,
      ),
  } as unknown as UserRepository;

  return new JwtAuthGuard(
    reflectorReturning(options.isPublic ?? false),
    tokens,
    revocations,
    users,
  );
}

function request(authorization?: string): Record<string, unknown> {
  return { headers: authorization === undefined ? {} : { authorization } };
}

describe('JwtAuthGuard', () => {
  it('skips explicitly public routes', async () => {
    const guard = createGuard({ isPublic: true });

    await expect(
      guard.canActivate(createExecutionContext(request())),
    ).resolves.toBe(true);
  });

  it('rejects requests without a bearer token', async () => {
    const guard = createGuard();

    await expect(
      guard.canActivate(createExecutionContext(request())),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects a malformed authorization header', async () => {
    const guard = createGuard();

    await expect(
      guard.canActivate(createExecutionContext(request('Basic abc'))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects a revoked token id', async () => {
    const guard = createGuard({ revoked: true });

    await expect(
      guard.canActivate(createExecutionContext(request('Bearer token'))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects when the account no longer exists', async () => {
    const guard = createGuard({ user: null });

    await expect(
      guard.canActivate(createExecutionContext(request('Bearer token'))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects a suspended account immediately', async () => {
    const guard = createGuard({
      user: createUser({ status: AccountStatus.SUSPENDED }),
    });

    await expect(
      guard.canActivate(createExecutionContext(request('Bearer token'))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects a token whose merchant claim drifted', async () => {
    const guard = createGuard({
      user: createUser({ merchantId: 'merchant-2' }),
    });

    await expect(
      guard.canActivate(createExecutionContext(request('Bearer token'))),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('attaches a user principal for a valid token', async () => {
    const guard = createGuard();
    const httpRequest = request('Bearer token');

    await expect(
      guard.canActivate(createExecutionContext(httpRequest)),
    ).resolves.toBe(true);

    expect(httpRequest['auth']).toMatchObject({
      kind: 'user',
      userId: 'user-1',
      merchantId: 'merchant-1',
      sessionId: 'session-1',
      accessTokenJti: 'jti-1',
      twoFactorEnabled: true,
    });
  });
});
