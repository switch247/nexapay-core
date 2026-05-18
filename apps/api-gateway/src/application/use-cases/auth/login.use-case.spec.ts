import { AccountStatus, Role } from '@nexapay/contracts';

import { User } from '../../../domain/entities/user.entity';
import { UnauthorizedError } from '../../../domain/errors/domain-error';
import type {
  PasswordHasher,
  TokenIssuer,
} from '../../../domain/ports/security';
import type { UserRepository } from '../../../domain/ports/repositories';
import type { SessionIssuer } from '../../services/session-issuer.service';
import { LoginUseCase } from './login.use-case';

const NOW = new Date('2026-01-01T00:00:00.000Z');

function createUser(
  overrides: {
    twoFactorEnabled?: boolean;
    status?: AccountStatus;
  } = {},
): User {
  return User.rehydrate({
    userId: 'user-1',
    merchantId: 'merchant-1',
    email: 'owner@example.com',
    passwordHash: 'password-hash',
    role: Role.MERCHANT_OWNER,
    status: overrides.status ?? AccountStatus.ACTIVE,
    twoFactor: overrides.twoFactorEnabled
      ? { enabled: true, secretEncrypted: 'enc', confirmedAt: NOW }
      : { enabled: false },
    createdAt: NOW,
    updatedAt: NOW,
  });
}

function setup(
  options: {
    user?: User | null;
    passwordMatches?: boolean;
  } = {},
) {
  const users = {
    create: jest.fn(),
    save: jest.fn().mockResolvedValue(undefined),
    findByEmail: jest
      .fn()
      .mockResolvedValue(
        options.user === undefined ? createUser() : options.user,
      ),
    findById: jest.fn(),
  } as unknown as UserRepository;

  const hasher: PasswordHasher = {
    hash: jest.fn(),
    verify: jest.fn().mockResolvedValue(options.passwordMatches ?? true),
    verifyDummy: jest.fn().mockResolvedValue(undefined),
  };

  const tokens: TokenIssuer = {
    issueAccess: jest.fn(),
    verifyAccess: jest.fn(),
    issueMfaChallenge: jest.fn().mockResolvedValue({
      token: 'challenge-token',
      jti: 'challenge-jti',
      expiresAt: new Date(NOW.getTime() + 300_000),
    }),
    verifyMfaChallenge: jest.fn(),
  };

  const session = {
    accessToken: 'access',
    accessTokenJti: 'jti',
    accessTokenExpiresInSeconds: 900,
    refreshToken: 'refresh',
    refreshTokenExpiresAt: new Date(NOW.getTime() + 86_400_000),
    sessionId: 'session-1',
    familyId: 'family-1',
  };

  const sessionIssuer = {
    issue: jest.fn().mockResolvedValue(session),
    accessTtlSeconds: jest.fn().mockReturnValue(900),
  } as unknown as SessionIssuer;

  const useCase = new LoginUseCase(
    users,
    hasher,
    tokens,
    { now: () => NOW },
    sessionIssuer,
  );

  return { useCase, users, hasher, tokens, sessionIssuer };
}

const COMMAND = { email: 'owner@example.com', password: 'Str0ng-Passw0rd!' };

describe('LoginUseCase', () => {
  it('runs the dummy hash for unknown emails and fails generically', async () => {
    const { useCase, hasher } = setup({ user: null });

    await expect(useCase.execute(COMMAND)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(hasher.verifyDummy).toHaveBeenCalledWith(COMMAND.password);
  });

  it('fails generically for a wrong password', async () => {
    const { useCase, sessionIssuer } = setup({ passwordMatches: false });

    await expect(useCase.execute(COMMAND)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(sessionIssuer.issue).not.toHaveBeenCalled();
  });

  it('rejects suspended accounts even with a valid password', async () => {
    const { useCase } = setup({
      user: createUser({ status: AccountStatus.SUSPENDED }),
    });

    await expect(useCase.execute(COMMAND)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('returns an MFA challenge instead of tokens when 2FA is enabled', async () => {
    const { useCase, tokens, sessionIssuer, users } = setup({
      user: createUser({ twoFactorEnabled: true }),
    });

    const result = await useCase.execute(COMMAND);

    expect(result).toMatchObject({
      mfaRequired: true,
      challengeToken: 'challenge-token',
    });
    expect(tokens.issueMfaChallenge).toHaveBeenCalledWith({
      userId: 'user-1',
      merchantId: 'merchant-1',
    });
    expect(sessionIssuer.issue).not.toHaveBeenCalled();
    expect(users.save).not.toHaveBeenCalled();
  });

  it('issues a password-only session and records the login', async () => {
    const { useCase, sessionIssuer, users } = setup();

    const result = await useCase.execute(COMMAND);

    expect(result.mfaRequired).toBe(false);
    expect(sessionIssuer.issue).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1' }),
      { amr: ['pwd'] },
    );
    expect(users.save).toHaveBeenCalledTimes(1);
  });
});
