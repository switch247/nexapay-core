import { Session } from './session.entity';

const NOW = new Date('2026-01-01T00:00:00.000Z');
const LATER = new Date(NOW.getTime() + 60_000);

function createSession() {
  return Session.rehydrate({
    sessionId: 'session-1',
    userId: 'user-1',
    merchantId: 'merchant-1',
    familyId: 'family-1',
    tokenHash: 'hash',
    accessTokenJti: 'jti-1',
    amr: ['pwd', 'totp'],
    twoFactorVerifiedAt: 1_767_225_600,
    expiresAt: new Date(NOW.getTime() + 86_400_000),
    createdAt: NOW,
  });
}

describe('Session', () => {
  it('is active before expiry and not revoked', () => {
    expect(createSession().isActive(LATER)).toBe(true);
  });

  it('is inactive once revoked', () => {
    const session = createSession();
    session.revoke(LATER, 'session-2');

    expect(session.isActive(LATER)).toBe(false);
    expect(session.revokedAt).toEqual(LATER);
    expect(session.replacedBySessionId).toBe('session-2');
  });

  it('preserves the original revocation timestamp', () => {
    const session = createSession();
    session.revoke(NOW);
    session.revoke(LATER);

    expect(session.revokedAt).toEqual(NOW);
  });

  it('is inactive when expired', () => {
    const session = createSession();

    expect(session.isActive(new Date(NOW.getTime() + 86_400_001))).toBe(false);
  });
});
