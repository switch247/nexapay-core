import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';

import { Role, type AuthMethod } from '@nexapay/contracts';
import type { Env } from '@nexapay/common';

import { UnauthorizedError } from '../../domain/errors/domain-error';
import type {
  AccessTokenClaims,
  IssuedAccessToken,
  TokenIssuer,
} from '../../domain/ports/security';

interface BasePayload {
  readonly sub?: unknown;
  readonly mid?: unknown;
  readonly typ?: unknown;
  readonly jti?: unknown;
  readonly role?: unknown;
  readonly sid?: unknown;
  readonly amr?: unknown;
  readonly tfaAt?: unknown;
  readonly exp?: number;
}

const ROLE_VALUES = new Set<string>(Object.values(Role));
const AUTH_METHODS = new Set<AuthMethod>(['pwd', 'totp']);

@Injectable()
export class JwtTokenIssuer implements TokenIssuer {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async issueAccess(
    claims: Omit<AccessTokenClaims, 'jti'>,
    ttlSeconds: number,
  ): Promise<IssuedAccessToken> {
    const jti = randomUUID();
    const token = await this.jwt.signAsync(
      {
        sub: claims.sub,
        mid: claims.mid,
        role: claims.role,
        sid: claims.sid,
        amr: claims.amr,
        typ: 'access',
        ...(claims.tfaAt !== undefined ? { tfaAt: claims.tfaAt } : {}),
      },
      { expiresIn: ttlSeconds, jwtid: jti },
    );

    return { token, jti, expiresAt: new Date(Date.now() + ttlSeconds * 1_000) };
  }

  async verifyAccess(token: string): Promise<AccessTokenClaims> {
    const payload = await this.verify(token);
    const amr = this.parseAuthMethods(payload.amr);

    if (
      payload.typ !== 'access' ||
      typeof payload.sub !== 'string' ||
      typeof payload.mid !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.role !== 'string' ||
      typeof payload.sid !== 'string' ||
      !ROLE_VALUES.has(payload.role)
    ) {
      throw new UnauthorizedError('Invalid access token');
    }

    return {
      sub: payload.sub,
      mid: payload.mid,
      role: payload.role as Role,
      sid: payload.sid,
      jti: payload.jti,
      amr,
      ...(typeof payload.tfaAt === 'number' ? { tfaAt: payload.tfaAt } : {}),
    };
  }

  async issueMfaChallenge(input: {
    userId: string;
    merchantId: string;
  }): Promise<{ token: string; jti: string; expiresAt: Date }> {
    const ttl = this.config.get('JWT_MFA_CHALLENGE_TTL_SECONDS', {
      infer: true,
    });
    const jti = randomUUID();

    const token = await this.jwt.signAsync(
      { sub: input.userId, mid: input.merchantId, typ: 'mfa' },
      { expiresIn: ttl, jwtid: jti },
    );

    return { token, jti, expiresAt: new Date(Date.now() + ttl * 1_000) };
  }

  async verifyMfaChallenge(
    token: string,
  ): Promise<{ userId: string; merchantId: string; jti: string }> {
    const payload = await this.verify(token);

    if (
      payload.typ !== 'mfa' ||
      typeof payload.sub !== 'string' ||
      typeof payload.mid !== 'string' ||
      typeof payload.jti !== 'string'
    ) {
      throw new UnauthorizedError('Invalid verification challenge');
    }

    return {
      userId: payload.sub,
      merchantId: payload.mid,
      jti: payload.jti,
    };
  }

  private async verify(token: string): Promise<BasePayload> {
    try {
      return await this.jwt.verifyAsync<BasePayload>(token);
    } catch {
      throw new UnauthorizedError('Invalid or expired token');
    }
  }

  private parseAuthMethods(value: unknown): AuthMethod[] {
    if (!Array.isArray(value) || value.length === 0) {
      throw new UnauthorizedError('Invalid access token');
    }

    const methods: AuthMethod[] = [];
    for (const candidate of value) {
      if (
        typeof candidate !== 'string' ||
        !AUTH_METHODS.has(candidate as AuthMethod)
      ) {
        throw new UnauthorizedError('Invalid access token');
      }
      methods.push(candidate as AuthMethod);
    }

    return methods;
  }
}
