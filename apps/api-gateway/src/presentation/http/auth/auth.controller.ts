import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { CompleteMfaLoginUseCase } from '../../../application/use-cases/auth/complete-mfa-login.use-case';
import { GetProfileUseCase } from '../../../application/use-cases/auth/get-profile.use-case';
import { LoginUseCase } from '../../../application/use-cases/auth/login.use-case';
import { LogoutUseCase } from '../../../application/use-cases/auth/logout.use-case';
import { RefreshSessionUseCase } from '../../../application/use-cases/auth/refresh-session.use-case';
import { RegisterMerchantUseCase } from '../../../application/use-cases/auth/register-merchant.use-case';
import { UnauthorizedError } from '../../../domain/errors/domain-error';
import { Public, RateLimit } from '../../decorators/auth.decorators';
import { CurrentUser } from '../../decorators/current-auth.decorator';
import { AuthCookieService } from '../../http/auth-cookie.service';
import type { UserPrincipal } from '../../http/principal';
import {
  toAuthResponse,
  toProfileResponse,
  type AuthResponse,
  type ProfileResponse,
  type TwoFactorChallengeResponse,
} from '../../http/response-mappers';
import { LoginDto, MfaVerifyDto, RegisterDto } from './dto/auth.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly registerMerchant: RegisterMerchantUseCase,
    private readonly login: LoginUseCase,
    private readonly completeMfaLogin: CompleteMfaLoginUseCase,
    private readonly refreshSession: RefreshSessionUseCase,
    private readonly logout: LogoutUseCase,
    private readonly getProfile: GetProfileUseCase,
    private readonly cookies: AuthCookieService,
  ) {}

  @RateLimit('auth')
  @Public()
  @Post('register')
  @HttpCode(201)
  async register(@Body() dto: RegisterDto): Promise<{
    merchantId: string;
    userId: string;
    email: string;
  }> {
    return this.registerMerchant.execute(dto);
  }

  @RateLimit('auth')
  @Public()
  @Post('login')
  @HttpCode(200)
  async signIn(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse | TwoFactorChallengeResponse> {
    const result = await this.login.execute(dto);

    if (result.mfaRequired) {
      return {
        mfaRequired: true,
        challengeToken: result.challengeToken,
        challengeExpiresAt: result.challengeExpiresAt.toISOString(),
      };
    }

    this.cookies.setRefreshCookie(
      response,
      result.session.refreshToken,
      result.session.refreshTokenExpiresAt,
    );

    return toAuthResponse(result.session, result.user);
  }

  /**
   * Second step of a two-factor login. The short-lived challenge token proves
   * the password was already verified, so this endpoint needs no password.
   */
  @RateLimit('auth')
  @Public()
  @Post('2fa/verify')
  @HttpCode(200)
  async verifyTwoFactor(
    @Body() dto: MfaVerifyDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const result = await this.completeMfaLogin.execute({
      challengeToken: dto.challengeToken,
      code: dto.code,
    });

    this.cookies.setRefreshCookie(
      response,
      result.session.refreshToken,
      result.session.refreshTokenExpiresAt,
    );

    return toAuthResponse(result.session, result.user);
  }

  @RateLimit('auth')
  @Public()
  @Post('refresh')
  @HttpCode(200)
  async rotate(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const token = this.cookies.readRefreshCookie(request);

    if (token === undefined) {
      throw new UnauthorizedError('Missing refresh token');
    }

    const result = await this.refreshSession.execute(token);

    this.cookies.setRefreshCookie(
      response,
      result.session.refreshToken,
      result.session.refreshTokenExpiresAt,
    );

    return toAuthResponse(result.session, result.user);
  }

  @RateLimit('auth')
  @Public()
  @Post('logout')
  @HttpCode(204)
  async signOut(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.logout.execute(this.cookies.readRefreshCookie(request));
    this.cookies.clearRefreshCookie(response);
  }

  @Get('me')
  async me(@CurrentUser() principal: UserPrincipal): Promise<ProfileResponse> {
    const profile = await this.getProfile.execute(principal.userId);
    return toProfileResponse(profile);
  }
}
