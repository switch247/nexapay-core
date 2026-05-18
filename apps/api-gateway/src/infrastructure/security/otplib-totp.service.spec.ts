import type { ConfigService } from '@nestjs/config';
import type { Env } from '@nexapay/common';

import { OtplibTotpService } from './otplib-totp.service';

function createService(): OtplibTotpService {
  const config = {
    get: () => 'NexaPay',
  } as unknown as ConfigService<Env, true>;

  return new OtplibTotpService(config);
}

describe('OtplibTotpService', () => {
  it('verifies the current code for a generated secret', () => {
    const service = createService();
    const secret = service.generateSecret();
    const code = service.generateCode(secret);

    expect(code).toMatch(/^\d{6}$/);
    expect(service.verify(secret, code)).toBe(true);
  });

  it('rejects malformed codes without consulting the algorithm', () => {
    const service = createService();
    const secret = service.generateSecret();

    expect(service.verify(secret, '12345')).toBe(false);
    expect(service.verify(secret, 'abcdef')).toBe(false);
    expect(service.verify(secret, '1234567')).toBe(false);
  });

  it('builds a standard otpauth URL', () => {
    const url = createService().buildOtpAuthUrl(
      'JBSWY3DPEHPK3PXP',
      'owner@example.com',
    );

    expect(url).toContain('otpauth://totp/');
    expect(url).toContain('NexaPay');
    expect(url).toContain('JBSWY3DPEHPK3PXP');
  });

  it('rejects a code for another secret', () => {
    const service = createService();
    const code = service.generateCode(service.generateSecret());

    expect(service.verify(service.generateSecret(), code)).toBe(false);
  });
});
