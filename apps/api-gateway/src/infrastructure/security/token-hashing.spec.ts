import type { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import type { Env } from '@nexapay/common';

import { HmacApiKeyHasher, Sha256RefreshTokenService } from './token-hashing';

const PEPPER = 'dev-only-api-key-hmac-secret-unit-tests-0123456789';

function createHasher(): HmacApiKeyHasher {
  const config = {
    get: () => PEPPER,
  } as unknown as ConfigService<Env, true>;

  return new HmacApiKeyHasher(config);
}

describe('HmacApiKeyHasher', () => {
  it('produces the expected keyed digest', () => {
    const secret = 'np_test_abcdefghijklmnopqrstuvwx';
    const expected = createHmac('sha256', PEPPER).update(secret).digest('hex');

    expect(createHasher().hash(secret)).toBe(expected);
  });

  it('is deterministic but keyed', () => {
    const hasher = createHasher();

    expect(hasher.hash('a')).toBe(hasher.hash('a'));
    expect(hasher.hash('a')).not.toBe(hasher.hash('b'));
  });
});

describe('Sha256RefreshTokenService', () => {
  it('generates distinct high-entropy tokens with matching hashes', () => {
    const service = new Sha256RefreshTokenService();
    const first = service.generate();
    const second = service.generate();

    expect(first.token).not.toBe(second.token);
    expect(first.hash).toHaveLength(64);
    expect(first.hash).toBe(service.hash(first.token));
  });
});
