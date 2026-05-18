import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, randomBytes } from 'node:crypto';

import type { Env } from '@nexapay/common';

import type {
  ApiKeyHasher,
  RefreshTokenService,
} from '../../domain/ports/security';

/**
 * API keys are high-entropy random values, so a fast keyed HMAC is appropriate
 * (unlike passwords, which need a slow KDF).
 */
@Injectable()
export class HmacApiKeyHasher implements ApiKeyHasher {
  private readonly pepper: string;

  constructor(config: ConfigService<Env, true>) {
    this.pepper = config.get('API_KEY_HMAC_SECRET', { infer: true });
  }

  hash(secret: string): string {
    return createHmac('sha256', this.pepper).update(secret).digest('hex');
  }
}

@Injectable()
export class Sha256RefreshTokenService implements RefreshTokenService {
  generate(): { token: string; hash: string } {
    const token = randomBytes(48).toString('base64url');

    return { token, hash: this.hash(token) };
  }

  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
