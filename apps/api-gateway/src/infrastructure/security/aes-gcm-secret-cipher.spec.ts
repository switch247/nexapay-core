import type { ConfigService } from '@nestjs/config';
import type { Env } from '@nexapay/common';

import { AesGcmSecretCipher } from './aes-gcm-secret-cipher';

const KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function createCipher(key = KEY): AesGcmSecretCipher {
  const config = {
    get: () => key,
  } as unknown as ConfigService<Env, true>;

  return new AesGcmSecretCipher(config);
}

describe('AesGcmSecretCipher', () => {
  it('round-trips a TOTP secret', () => {
    const cipher = createCipher();
    const secret = 'JBSWY3DPEHPK3PXP';

    const encrypted = cipher.encrypt(secret);

    expect(encrypted).not.toContain(secret);
    expect(encrypted.startsWith('v1.')).toBe(true);
    expect(cipher.decrypt(encrypted)).toBe(secret);
  });

  it('produces a different envelope for every encryption (random IV)', () => {
    const cipher = createCipher();

    expect(cipher.encrypt('secret')).not.toBe(cipher.encrypt('secret'));
  });

  it('rejects a tampered payload', () => {
    const cipher = createCipher();
    const [version, iv, tag, ciphertext] = cipher
      .encrypt('secret')
      .split('.') as [string, string, string, string];
    const tampered = `${version}.${iv}.${tag}.${ciphertext.slice(0, -2)}AA`;

    expect(() => cipher.decrypt(tampered)).toThrow();
  });

  it('rejects a payload encrypted with a different key', () => {
    const encrypted = createCipher().encrypt('secret');
    const otherKey = KEY.replace(/^./, 'f');

    expect(() => createCipher(otherKey).decrypt(encrypted)).toThrow();
  });

  it('rejects a malformed envelope', () => {
    expect(() => createCipher().decrypt('not-an-envelope')).toThrow(
      /Malformed/,
    );
  });
});
