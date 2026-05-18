import { AccountStatus, Role } from '@nexapay/contracts';

import { User } from './user.entity';

const NOW = new Date('2026-01-01T00:00:00.000Z');

function createUser(): User {
  return User.rehydrate({
    userId: 'user-1',
    merchantId: 'merchant-1',
    email: 'owner@example.com',
    passwordHash: 'hash',
    role: Role.MERCHANT_OWNER,
    status: AccountStatus.ACTIVE,
    twoFactor: { enabled: false },
    createdAt: NOW,
    updatedAt: NOW,
  });
}

describe('User', () => {
  it('stages a secret without enabling the factor', () => {
    const user = createUser();

    user.stageTwoFactorSecret('encrypted', NOW);

    expect(user.hasTwoFactorEnabled()).toBe(false);
    expect(user.twoFactor.secretEncrypted).toBe('encrypted');
  });

  it('enables and then disables the second factor', () => {
    const user = createUser();

    user.enableTwoFactor('encrypted', NOW);
    expect(user.hasTwoFactorEnabled()).toBe(true);
    expect(user.twoFactor.confirmedAt).toEqual(NOW);

    user.disableTwoFactor(NOW);
    expect(user.hasTwoFactorEnabled()).toBe(false);
    expect(user.twoFactor.secretEncrypted).toBeUndefined();
  });

  it('records the last login without mutating other fields', () => {
    const user = createUser();

    user.markLoggedIn(NOW);

    expect(user.lastLoginAt).toEqual(NOW);
    expect(user.role).toBe(Role.MERCHANT_OWNER);
  });
});
