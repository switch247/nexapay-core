import { ApiKeyEnvironment, ApiKeyStatus } from '@nexapay/contracts';

import { ApiKey } from './api-key.entity';

const NOW = new Date('2026-01-01T00:00:00.000Z');

function issue(overrides: Partial<Parameters<typeof ApiKey.issue>[0]> = {}) {
  return ApiKey.issue({
    apiKeyId: 'key-1',
    merchantId: 'merchant-1',
    name: '  Production key  ',
    environment: ApiKeyEnvironment.LIVE,
    keyPrefix: 'np_live_abcdef',
    lastFour: 'wxyz',
    keyHash: 'hash',
    scopes: ['payments:read'],
    now: NOW,
    ...overrides,
  });
}

describe('ApiKey', () => {
  it('normalizes the name and never exposes the secret in the mask', () => {
    const apiKey = issue();

    expect(apiKey.name).toBe('Production key');
    expect(apiKey.status).toBe(ApiKeyStatus.ACTIVE);
    expect(apiKey.isActive()).toBe(true);
    expect(apiKey.maskedValue()).toBe('np_live_abcdef…wxyz');
    expect(apiKey.maskedValue()).not.toContain('hash');
  });

  it('rejects short names', () => {
    expect(() => issue({ name: 'a' })).toThrow(/between 2 and 80/);
  });

  it('throttles last-used updates within a minute', () => {
    const apiKey = issue();

    apiKey.touch(NOW);
    expect(apiKey.lastUsedAt).toEqual(NOW);

    apiKey.touch(new Date(NOW.getTime() + 30_000));
    expect(apiKey.lastUsedAt).toEqual(NOW);

    const later = new Date(NOW.getTime() + 61_000);
    apiKey.touch(later);
    expect(apiKey.lastUsedAt).toEqual(later);
  });

  it('revokes idempotently', () => {
    const apiKey = issue();

    apiKey.revoke(NOW);
    apiKey.revoke(new Date(NOW.getTime() + 1_000));

    expect(apiKey.status).toBe(ApiKeyStatus.REVOKED);
    expect(apiKey.revokedAt).toEqual(NOW);
    expect(apiKey.isActive()).toBe(false);
  });

  it('marks a rotated key and links the replacement', () => {
    const apiKey = issue();

    apiKey.markRotated(NOW, 'key-2');

    expect(apiKey.status).toBe(ApiKeyStatus.ROTATED);
    expect(apiKey.toProps().rotatedToApiKeyId).toBe('key-2');
    expect(apiKey.revokedAt).toEqual(NOW);
  });
});
