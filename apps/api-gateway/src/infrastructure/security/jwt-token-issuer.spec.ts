import { type ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@nexapay/contracts';
import type { Env } from '@nexapay/common';

import { UnauthorizedError } from '../../domain/errors/domain-error';
import { JwtTokenIssuer } from './jwt-token-issuer';

const SECRET = 'dev-only-access-secret-for-unit-tests-0123456789';
const ISSUER = 'nexapay';
const AUDIENCE = 'nexapay-api';

function createIssuer(): JwtTokenIssuer {
  const config = {
    get: (key: string): number | string => {
      const values: Record<string, number | string> = {
        JWT_MFA_CHALLENGE_TTL_SECONDS: 300,
      };
      return values[key] ?? '';
    },
  } as unknown as ConfigService<Env, true>;

  const jwt = new JwtService({
    secret: SECRET,
    signOptions: { issuer: ISSUER, audience: AUDIENCE, algorithm: 'HS256' },
    verifyOptions: {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    },
  });

  return new JwtTokenIssuer(jwt, config);
}

const claims = {
  sub: 'user-1',
  mid: 'merchant-1',
  role: Role.MERCHANT_OWNER,
  sid: 'session-1',
  amr: ['pwd', 'totp'] as const,
  tfaAt: 1_767_225_600,
};

describe('JwtTokenIssuer', () => {
  it('issues and verifies an access token with all claims', async () => {
    const issuer = createIssuer();

    const issued = await issuer.issueAccess(claims, 900);
    const verified = await issuer.verifyAccess(issued.token);

    expect(verified.sub).toBe(claims.sub);
    expect(verified.mid).toBe(claims.mid);
    expect(verified.role).toBe(Role.MERCHANT_OWNER);
    expect(verified.sid).toBe('session-1');
    expect(verified.jti).toBe(issued.jti);
    expect(verified.amr).toEqual(['pwd', 'totp']);
    expect(verified.tfaAt).toBe(claims.tfaAt);
    expect(issued.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('rejects a token signed with another secret', async () => {
    const foreign = new JwtService({
      secret: 'a-completely-different-secret-0123456789abcdef',
      signOptions: { issuer: ISSUER, audience: AUDIENCE },
    });
    const token = await foreign.signAsync(
      {
        sub: 'user-1',
        mid: 'merchant-1',
        role: Role.ADMIN,
        sid: 's',
        amr: ['pwd'],
        typ: 'access',
      },
      { jwtid: 'jti', expiresIn: 60 },
    );

    await expect(createIssuer().verifyAccess(token)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('rejects an access token that lacks the access type', async () => {
    const jwt = new JwtService({
      secret: SECRET,
      signOptions: { issuer: ISSUER, audience: AUDIENCE },
    });
    const token = await jwt.signAsync(
      {
        sub: 'user-1',
        mid: 'merchant-1',
        role: Role.ADMIN,
        sid: 's',
        amr: ['pwd'],
        typ: 'other',
      },
      { jwtid: 'jti', expiresIn: 60 },
    );

    await expect(createIssuer().verifyAccess(token)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('issues and verifies an MFA challenge', async () => {
    const issuer = createIssuer();

    const challenge = await issuer.issueMfaChallenge({
      userId: 'user-1',
      merchantId: 'merchant-1',
    });
    const verified = await issuer.verifyMfaChallenge(challenge.token);

    expect(verified).toEqual({
      userId: 'user-1',
      merchantId: 'merchant-1',
      jti: challenge.jti,
    });
  });

  it('does not accept an MFA challenge as an access token', async () => {
    const issuer = createIssuer();
    const challenge = await issuer.issueMfaChallenge({
      userId: 'user-1',
      merchantId: 'merchant-1',
    });

    await expect(issuer.verifyAccess(challenge.token)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('does not accept an access token as an MFA challenge', async () => {
    const issuer = createIssuer();
    const access = await issuer.issueAccess(claims, 900);

    await expect(
      issuer.verifyMfaChallenge(access.token),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
