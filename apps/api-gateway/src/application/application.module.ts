import { Module } from '@nestjs/common';

import { LedgerClientModule } from '../infrastructure/ledger/ledger-client.module';
import { PersistenceModule } from '../infrastructure/persistence/mongo/persistence.module';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { SecurityModule } from '../infrastructure/security/security.module';
import { SessionIssuer } from './services/session-issuer.service';
import { ListMerchantsUseCase } from './use-cases/admin/list-merchants.use-case';
import {
  CreateApiKeyUseCase,
  ListApiKeysUseCase,
  RevokeApiKeyUseCase,
  RotateApiKeyUseCase,
} from './use-cases/api-keys/api-key.use-cases';
import { CompleteMfaLoginUseCase } from './use-cases/auth/complete-mfa-login.use-case';
import { GetProfileUseCase } from './use-cases/auth/get-profile.use-case';
import { LoginUseCase } from './use-cases/auth/login.use-case';
import { LogoutUseCase } from './use-cases/auth/logout.use-case';
import { RefreshSessionUseCase } from './use-cases/auth/refresh-session.use-case';
import { RegisterMerchantUseCase } from './use-cases/auth/register-merchant.use-case';
import { GetMerchantUseCase } from './use-cases/merchant/get-merchant.use-case';
import {
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  StartTwoFactorUseCase,
} from './use-cases/two-factor/two-factor.use-cases';

const USE_CASES = [
  RegisterMerchantUseCase,
  LoginUseCase,
  CompleteMfaLoginUseCase,
  RefreshSessionUseCase,
  LogoutUseCase,
  GetProfileUseCase,
  StartTwoFactorUseCase,
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  CreateApiKeyUseCase,
  ListApiKeysUseCase,
  RotateApiKeyUseCase,
  RevokeApiKeyUseCase,
  ListMerchantsUseCase,
  GetMerchantUseCase,
] as const;

/**
 * Orchestration layer. It owns no framework-specific request objects, only the
 * ports exposed by the domain.
 */
@Module({
  imports: [PersistenceModule, RedisModule, SecurityModule, LedgerClientModule],
  providers: [SessionIssuer, ...USE_CASES],
  exports: [
    PersistenceModule,
    RedisModule,
    SecurityModule,
    LedgerClientModule,
    SessionIssuer,
    ...USE_CASES,
  ],
})
export class ApplicationModule {}
