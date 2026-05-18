import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import type { Env } from '@nexapay/common';

import type { SecretCipher } from '../../domain/ports/security';

const VERSION = 'v1';
const IV_BYTES = 12;

/** AES-256-GCM envelope used for TOTP seeds at rest. */
@Injectable()
export class AesGcmSecretCipher implements SecretCipher {
  private readonly key: Buffer;

  constructor(config: ConfigService<Env, true>) {
    const keyHex: string = config.get('TOTP_ENCRYPTION_KEY', { infer: true });
    this.key = Buffer.from(keyHex, 'hex');
  }

  encrypt(plain: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(plain, 'utf8'),
      cipher.final(),
    ]);

    return [
      VERSION,
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  decrypt(payload: string): string {
    const [version, ivPart, tagPart, ciphertextPart] = payload.split('.');

    if (
      version !== VERSION ||
      ivPart === undefined ||
      tagPart === undefined ||
      ciphertextPart === undefined
    ) {
      throw new Error('Malformed encrypted secret');
    }

    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      Buffer.from(ivPart, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));

    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}
