import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';

import { CommonModule, type Env } from '@nexapay/common';

import { ApplicationModule } from './application/application.module';
import { ApiKeyAuthGuard } from './presentation/guards/api-key-auth.guard';
import { JwtAuthGuard } from './presentation/guards/jwt-auth.guard';
import { RateLimitGuard } from './presentation/guards/rate-limit.guard';
import { RolesGuard } from './presentation/guards/roles.guard';
import { TenantGuard } from './presentation/guards/tenant.guard';
import { TwoFactorGuard } from './presentation/guards/two-factor.guard';
import { DomainExceptionFilter } from './presentation/filters/domain-exception.filter';
import { PresentationModule } from './presentation/presentation.module';

/**
 * Edge API: authentication, merchant developer portal, payment entry points,
 * webhook sandbox tooling.
 *
 * Guard order is the security contract:
 *   1. JwtAuthGuard    default-deny access tokens
 *   2. ApiKeyAuthGuard machine-to-machine keys on opted-in routes
 *   3. RateLimitGuard  distributed per-principal/IP throttling
 *   4. TenantGuard     merchant claim must match the route tenant
 *   5. RolesGuard      explicit role allow-list
 *   6. TwoFactorGuard  step-up TOTP on sensitive operations
 */
@Module({
  imports: [
    CommonModule,
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: {
          algorithm: 'HS256',
          issuer: config.get('JWT_ISSUER', { infer: true }),
          audience: config.get('JWT_AUDIENCE', { infer: true }),
        },
        verifyOptions: {
          algorithms: ['HS256'],
          issuer: config.get('JWT_ISSUER', { infer: true }),
          audience: config.get('JWT_AUDIENCE', { infer: true }),
        },
      }),
    }),
    ApplicationModule,
    PresentationModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ApiKeyAuthGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: TwoFactorGuard },
    { provide: APP_FILTER, useClass: DomainExceptionFilter },
  ],
})
export class ApiGatewayModule {}
