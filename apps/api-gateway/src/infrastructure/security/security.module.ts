import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '@nexapay/common';

import {
  API_KEY_HASHER,
  CLOCK,
  PASSWORD_HASHER,
  PII_PROTECTOR,
  REFRESH_TOKEN_SERVICE,
  SECRET_CIPHER,
  TOKEN_ISSUER,
  TOTP_SERVICE,
} from '../../domain/ports/tokens';
import { aesGcmCipherFromHex } from './aes-gcm-cipher';
import { BcryptPasswordHasher } from './bcrypt-password-hasher';
import { JwtTokenIssuer } from './jwt-token-issuer';
import { OtplibTotpService } from './otplib-totp.service';
import { AesGcmPiiProtector } from './pii-protector';
import { HmacApiKeyHasher, Sha256RefreshTokenService } from './token-hashing';
import { SystemClock } from '../time/system-clock';

/**
 * Cryptography and time adapters. Every port used by the application layer is
 * bound here; swapping bcrypt for argon2 or HS256 for RS256 stays local.
 *
 * Two independent AES-256-GCM keys are used on purpose: a compromise of the
 * TOTP seed key must not expose PII columns, and vice versa.
 */
@Module({
  providers: [
    BcryptPasswordHasher,
    JwtTokenIssuer,
    Sha256RefreshTokenService,
    HmacApiKeyHasher,
    OtplibTotpService,
    SystemClock,
    {
      provide: SECRET_CIPHER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        aesGcmCipherFromHex(config.get('TOTP_ENCRYPTION_KEY', { infer: true })),
    },
    {
      provide: PII_PROTECTOR,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new AesGcmPiiProtector(
          config.get('PII_ENCRYPTION_KEY', { infer: true }),
          config.get('PII_INDEX_SECRET', { infer: true }),
        ),
    },
    { provide: PASSWORD_HASHER, useExisting: BcryptPasswordHasher },
    { provide: TOKEN_ISSUER, useExisting: JwtTokenIssuer },
    { provide: REFRESH_TOKEN_SERVICE, useExisting: Sha256RefreshTokenService },
    { provide: API_KEY_HASHER, useExisting: HmacApiKeyHasher },
    { provide: TOTP_SERVICE, useExisting: OtplibTotpService },
    { provide: CLOCK, useExisting: SystemClock },
  ],
  exports: [
    PASSWORD_HASHER,
    TOKEN_ISSUER,
    REFRESH_TOKEN_SERVICE,
    API_KEY_HASHER,
    SECRET_CIPHER,
    PII_PROTECTOR,
    TOTP_SERVICE,
    CLOCK,
  ],
})
export class SecurityModule {}
