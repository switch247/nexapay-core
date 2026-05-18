import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { authenticator } from 'otplib';

import type { Env } from '@nexapay/common';

import type { TotpService } from '../../domain/ports/security';

@Injectable()
export class OtplibTotpService implements TotpService {
  private readonly totp = authenticator.clone({ window: 1 });
  private readonly issuer: string;

  constructor(config: ConfigService<Env, true>) {
    this.issuer = config.get('TOTP_ISSUER', { infer: true });
  }

  generateSecret(): string {
    return this.totp.generateSecret();
  }

  buildOtpAuthUrl(secret: string, accountName: string): string {
    return this.totp.keyuri(accountName, this.issuer, secret);
  }

  verify(secret: string, code: string): boolean {
    if (!/^\d{6}$/.test(code)) {
      return false;
    }

    return this.totp.check(code, secret);
  }

  generateCode(secret: string): string {
    return this.totp.generate(secret);
  }
}
