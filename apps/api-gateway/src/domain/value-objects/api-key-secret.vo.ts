import { randomBytes } from 'node:crypto';

import { ApiKeyEnvironment } from '@nexapay/contracts';
import { ValidationError } from '../errors/domain-error';

const SECRET_BYTES = 24;
const VISIBLE_PREFIX_LENGTH = 6;
const LAST_FOUR_LENGTH = 4;
const SECRET_PATTERN = /^np_(test|live)_[A-Za-z0-9_-]{24,}$/;

export interface ParsedApiKey {
  readonly environment: ApiKeyEnvironment;
  readonly raw: string;
}

/**
 * Merchant API key value object. The raw value is returned to the merchant
 * exactly once; only its HMAC is persisted.
 */
export class ApiKeySecret {
  private constructor(
    readonly value: string,
    readonly prefix: string,
    readonly lastFour: string,
    readonly environment: ApiKeyEnvironment,
  ) {}

  static generate(environment: ApiKeyEnvironment): ApiKeySecret {
    const segment = environment === ApiKeyEnvironment.LIVE ? 'live' : 'test';
    const random = randomBytes(SECRET_BYTES).toString('base64url');
    const value = `np_${segment}_${random}`;

    return new ApiKeySecret(
      value,
      `np_${segment}_${random.slice(0, VISIBLE_PREFIX_LENGTH)}`,
      value.slice(-LAST_FOUR_LENGTH),
      environment,
    );
  }

  static parse(raw: string): ParsedApiKey {
    const match = SECRET_PATTERN.exec(raw.trim());

    if (!match) {
      throw new ValidationError('Malformed API key');
    }

    return {
      environment:
        match[1] === 'live' ? ApiKeyEnvironment.LIVE : ApiKeyEnvironment.TEST,
      raw: raw.trim(),
    };
  }
}
