import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import type { Env } from '@nexapay/common';

export const REFRESH_COOKIE_NAME = 'nexapay_rt';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

/**
 * The refresh token only ever travels in an HttpOnly cookie scoped to the auth
 * endpoints, so JavaScript (and therefore XSS) cannot read it.
 */
@Injectable()
export class AuthCookieService {
  private readonly secure: boolean;
  private readonly domain: string | undefined;

  constructor(config: ConfigService<Env, true>) {
    this.secure = config.get('COOKIE_SECURE', { infer: true });
    this.domain = config.get('COOKIE_DOMAIN', { infer: true });
  }

  setRefreshCookie(response: Response, token: string, expiresAt: Date): void {
    response.cookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'strict',
      path: REFRESH_COOKIE_PATH,
      expires: expiresAt,
      ...(this.domain !== undefined ? { domain: this.domain } : {}),
    });
  }

  clearRefreshCookie(response: Response): void {
    response.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'strict',
      path: REFRESH_COOKIE_PATH,
      ...(this.domain !== undefined ? { domain: this.domain } : {}),
    });
  }

  readRefreshCookie(request: Request): string | undefined {
    const cookies: unknown = request.cookies;

    if (typeof cookies !== 'object' || cookies === null) {
      return undefined;
    }

    const value = (cookies as Record<string, unknown>)[REFRESH_COOKIE_NAME];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }
}
