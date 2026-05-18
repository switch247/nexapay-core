import { AccountStatus, Role } from '@nexapay/contracts';

import { Session } from '../../../domain/entities/session.entity';
import { User } from '../../../domain/entities/user.entity';
import { UnauthorizedError } from '../../../domain/errors/domain-error';
import type {
  RefreshTokenService,
  RevocationStore,
} from '../../../domain/ports/security';
import type {
  SessionRepository,
  UserRepository,
} from '../../../domain/ports/repositories';
import type { SessionIssuer } from '../../services/session-issuer.service';
import { RefreshSessionUseCase } from './refresh-session.use-case';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const LATER = new Date(NOW.getTime() + 1_000);

function createSession(
  overrides: {
    revokedAt?: Date;
    expiresAt?: Date;
  } = {},
): Session {
  return Session.rehydrate({
    sessionId: 'session-1',
    userId: 'user-1',
    merchantId: 'merchant-1',
    familyId: 'family-1',
    tokenHash: 'current-hash',
    accessTokenJti: 'jti-1',
    amr: ['pwd', 'totp'],
    twoFactorVerifiedAt: 1_767_225_600,
    expiresAt: overrides.expiresAt ?? new Date(NOW.getTime() + 86_400_000),
    createdAt: NOW,
    ...(overrides.revokedAt !== undefined
      ? { revokedAt: overrides.revokedAt }
      : {}),
  });
}

function createUser(): User {
  return User.rehydrate({
    userId: 'user-1',
    merchantId: 'merchant-1',
    email: 'owner@example.com',
    passwordHash: 'hash',
    role: Role.MERCHANT_OWNER,
    status: AccountStatus.ACTIVE,
    twoFactor: { enabled: true, secretEncrypted: 'enc', confirmedAt: NOW },
    createdAt: NOW,
    updatedAt: NOW,
  });
}

function setup(
  options: {
    current?: Session | null;
    family?: Session[];
    user?: User | null;
  } = {},
) {
  const sessions = {
    create: jest.fn(),
    findByTokenHash: jest
      .fn()
      .mockResolvedValue(
        options.current === undefined ? createSession() : options.current,
      ),
    findByFamily: jest.fn().mockResolvedValue(options.family ?? []),
    save: jest.fn().mockResolvedValue(undefined),
  } as unknown as SessionRepository;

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

  const refreshTokens: RefreshTokenService = {
    generate: jest.fn().mockReturnValue({ token: 'next', hash: 'next-hash' }),
    hash: jest.fn().mockReturnValue('current-hash'),
  };

  const revocations: RevocationStore = {
    revoke: jest.fn().mockResolvedValue(undefined),
    isRevoked: jest.fn(),
  };

  const nextSession = {
    accessToken: 'access',
    accessTokenJti: 'jti-2',
    accessTokenExpiresInSeconds: 900,
    refreshToken: 'next',
    refreshTokenExpiresAt: new Date(NOW.getTime() + 86_400_000),
    sessionId: 'session-2',
    familyId: 'family-1',
  };

  const sessionIssuer = {
    issue: jest.fn().mockResolvedValue(nextSession),
    accessTtlSeconds: jest.fn().mockReturnValue(900),
  } as unknown as SessionIssuer;

  const useCase = new RefreshSessionUseCase(
    sessions,
    users,
    refreshTokens,
    revocations,
    { now: () => LATER },
    sessionIssuer,
  );

  return { useCase, sessions, users, revocations, sessionIssuer };
}

describe('RefreshSessionUseCase', () => {
  it('rejects an unknown refresh token', async () => {
    const { useCase } = setup({ current: null });

    await expect(useCase.execute('unknown')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('revokes the whole family when a rotated token is replayed', async () => {
    const unionMember = createSession();
    const revoked = createSession({ revokedAt: NOW });
    const { useCase, revocations } = setup({
      current: revoked,
      family: [revoked, unionMember],
    });

    await expect(useCase.execute('replayed')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(revocations.revoke).toHaveBeenCalledTimes(2);
    expect(revocations.revoke).toHaveBeenCalledWith('jti-1', 900);
  });

  it('rejects an expired refresh token', async () => {
    const { useCase } = setup({
      current: createSession({ expiresAt: new Date(NOW.getTime() - 1) }),
    });

    await expect(useCase.execute('expired')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('rotates the session and preserves the auth methods', async () => {
    const current = createSession();
    const { useCase, sessions, sessionIssuer } = setup({ current });

    const result = await useCase.execute('valid');

    expect(sessionIssuer.issue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        amr: ['pwd', 'totp'],
        familyId: 'family-1',
        twoFactorVerifiedAt: 1_767_225_600,
      }),
    );
    expect(result.session.sessionId).toBe('session-2');
    expect(current.revokedAt).toEqual(LATER);
    expect(current.replacedBySessionId).toBe('session-2');
    expect(sessions.save).toHaveBeenCalledWith(current);
  });

  it('revokes the family when the user is no longer active', async () => {
    const member = createSession({ revokedAt: NOW });
    const { useCase, revocations } = setup({
      current: createSession(),
      user: null,
      family: [member],
    });

    await expect(useCase.execute('valid')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(revocations.revoke).toHaveBeenCalledTimes(1);
  });
});
