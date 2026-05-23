import { Module } from '@nestjs/common';

import { ApplicationModule } from '../application/application.module';
import { AdminController } from './http/admin/admin.controller';
import { ApiKeysController } from './http/api-keys/api-keys.controller';
import { MerchantApiKeyController } from './http/api-keys/merchant-api-key.controller';
import { AuthController } from './http/auth/auth.controller';
import { TwoFactorController } from './http/auth/two-factor.controller';
import { AuthCookieService } from './http/auth-cookie.service';
import { MerchantController } from './http/merchants/merchant.controller';
import { PaymentsController } from './http/payments/payment.controller';
import { PortalController } from './http/portal/portal.controller';

@Module({
  imports: [ApplicationModule],
  controllers: [
    AuthController,
    TwoFactorController,
    ApiKeysController,
    MerchantApiKeyController,
    MerchantController,
    PaymentsController,
    PortalController,
    AdminController,
  ],
  providers: [AuthCookieService],
})
export class PresentationModule {}
