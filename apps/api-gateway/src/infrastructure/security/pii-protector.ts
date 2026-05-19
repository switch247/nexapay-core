import { createHmac } from 'node:crypto';

import type { PiiProtector } from '../../domain/ports/security';
import { aesGcmCipherFromHex, type AesGcmCipher } from './aes-gcm-cipher';

/**
 * Protects PII columns with a randomised AES-256-GCM envelope plus a keyed
 * blind index. The index is deterministic so uniqueness constraints and
 * equality lookups keep working without ever storing plaintext.
 */
export class AesGcmPiiProtector implements PiiProtector {
  private readonly cipher: AesGcmCipher;
  private readonly indexKey: Buffer;

  constructor(piiEncryptionKeyHex: string, piiIndexSecret: string) {
    this.cipher = aesGcmCipherFromHex(piiEncryptionKeyHex);
    this.indexKey = Buffer.from(piiIndexSecret, 'utf8');
  }

  encrypt(plain: string): string {
    return this.cipher.encrypt(plain);
  }

  decrypt(envelope: string): string {
    return this.cipher.decrypt(envelope);
  }

  blindIndex(normalised: string): string {
    return createHmac('sha256', this.indexKey)
      .update(normalised, 'utf8')
      .digest('hex');
  }
}
