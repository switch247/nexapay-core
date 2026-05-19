import { AesGcmPiiProtector } from './pii-protector';

const ENCRYPTION_KEY =
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const INDEX_SECRET = 'unit-test-pii-index-secret-0123456789';

function createProtector(
  encryptionKey = ENCRYPTION_KEY,
  indexSecret = INDEX_SECRET,
): AesGcmPiiProtector {
  return new AesGcmPiiProtector(encryptionKey, indexSecret);
}

describe('AesGcmPiiProtector', () => {
  it('encrypts and decrypts PII without exposing plaintext', () => {
    const protector = createProtector();
    const email = 'owner@example.com';

    const envelope = protector.encrypt(email);

    expect(envelope).not.toContain(email);
    expect(envelope.startsWith('v1.')).toBe(true);
    expect(protector.decrypt(envelope)).toBe(email);
  });

  it('randomises ciphertext but keeps the blind index deterministic', () => {
    const protector = createProtector();

    expect(protector.encrypt('owner@example.com')).not.toBe(
      protector.encrypt('owner@example.com'),
    );
    expect(protector.blindIndex('owner@example.com')).toBe(
      protector.blindIndex('owner@example.com'),
    );
    expect(protector.blindIndex('owner@example.com')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('derives different indexes for different values and keys', () => {
    const protector = createProtector();

    expect(protector.blindIndex('a@example.com')).not.toBe(
      protector.blindIndex('b@example.com'),
    );
    expect(protector.blindIndex('a@example.com')).not.toBe(
      createProtector(ENCRYPTION_KEY, `${INDEX_SECRET}-other`).blindIndex(
        'a@example.com',
      ),
    );
  });

  it('does not decrypt with a different encryption key', () => {
    const envelope = createProtector().encrypt('owner@example.com');
    const otherKey = ENCRYPTION_KEY.replace(/^./, '0');

    expect(() => createProtector(otherKey).decrypt(envelope)).toThrow();
  });
});
