import { Module } from '@nestjs/common';

import {
  CLOCK,
  API_KEY_HASHER,
  PASSWORD_HASHER,
  REFRESH_TOKEN_SERVICE,
  SECRET_CIPHER,
  TOKEN_ISSUER,
  TOTP_SERVICE,
} from '../../domain/ports/tokens';
import { AesGcmSecretCipher } from './aes-gcm-secret-cipher';
import { BcryptPasswordHasher } from './bcrypt-password-hasher';
import { JwtTokenIssuer } from './jwt-token-issuer';
import { OtplibTotpService } from './otplib-totp.service';
import { HmacApiKeyHasher, Sha256RefreshTokenService } from './token-hashing';
import { SystemClock } from '../time/system-clock';

/**
 * Cryptography and time adapters. Every port used by the application layer is
 * bound here; swapping bcrypt for argon2 or HS256 for RS256 stays local.
 */
@Module({
  providers: [
    BcryptPasswordHasher,
    JwtTokenIssuer,
    Sha256RefreshTokenService,
    HmacApiKeyHasher,
    AesGcmSecretCipher,
    OtplibTotpService,
    SystemClock,
    { provide: PASSWORD_HASHER, useExisting: BcryptPasswordHasher },
    { provide: TOKEN_ISSUER, useExisting: JwtTokenIssuer },
    { provide: REFRESH_TOKEN_SERVICE, useExisting: Sha256RefreshTokenService },
    { provide: API_KEY_HASHER, useExisting: HmacApiKeyHasher },
    { provide: SECRET_CIPHER, useExisting: AesGcmSecretCipher },
    { provide: TOTP_SERVICE, useExisting: OtplibTotpService },
    { provide: CLOCK, useExisting: SystemClock },
  ],
  exports: [
    PASSWORD_HASHER,
    TOKEN_ISSUER,
    REFRESH_TOKEN_SERVICE,
    API_KEY_HASHER,
    SECRET_CIPHER,
    TOTP_SERVICE,
    CLOCK,
  ],
})
export class SecurityModule {}
