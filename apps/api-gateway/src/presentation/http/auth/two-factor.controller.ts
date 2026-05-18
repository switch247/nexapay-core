import { Body, Controller, HttpCode, Post } from '@nestjs/common';

import {
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  StartTwoFactorUseCase,
} from '../../../application/use-cases/two-factor/two-factor.use-cases';
import { RequireTwoFactor } from '../../decorators/auth.decorators';
import { CurrentUser } from '../../decorators/current-auth.decorator';
import type { UserPrincipal } from '../../http/principal';
import { MfaConfirmDto, MfaDisableDto } from './dto/auth.dto';

@Controller('auth/2fa')
export class TwoFactorController {
  constructor(
    private readonly startTwoFactor: StartTwoFactorUseCase,
    private readonly confirmTwoFactor: ConfirmTwoFactorUseCase,
    private readonly disableTwoFactor: DisableTwoFactorUseCase,
  ) {}

  /** Returns the TOTP secret and otpauth URL exactly once, before confirmation. */
  @Post('setup')
  @HttpCode(200)
  async setup(@CurrentUser() principal: UserPrincipal): Promise<{
    secret: string;
    otpauthUrl: string;
  }> {
    return this.startTwoFactor.execute(principal.userId);
  }

  @Post('confirm')
  @HttpCode(204)
  async confirm(
    @CurrentUser() principal: UserPrincipal,
    @Body() dto: MfaConfirmDto,
  ): Promise<void> {
    await this.confirmTwoFactor.execute(principal.userId, dto.code);
  }

  /**
   * Disabling the second factor needs the password *and* a current code, so a
   * stolen access token cannot silently remove the protection.
   */
  @RequireTwoFactor()
  @Post('disable')
  @HttpCode(204)
  async disable(
    @CurrentUser() principal: UserPrincipal,
    @Body() dto: MfaDisableDto,
  ): Promise<void> {
    await this.disableTwoFactor.execute(
      principal.userId,
      dto.password,
      dto.code,
    );
  }
}
