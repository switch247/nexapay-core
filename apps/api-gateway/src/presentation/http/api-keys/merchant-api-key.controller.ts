import { Controller, Get } from '@nestjs/common';

import { GetMerchantUseCase } from '../../../application/use-cases/merchant/get-merchant.use-case';
import {
  ApiKeyAuth,
  Public,
  RateLimit,
} from '../../decorators/auth.decorators';
import { CurrentApiKey } from '../../decorators/current-auth.decorator';
import type { ApiKeyPrincipal } from '../../http/principal';
import { toMerchantSummary } from '../../http/response-mappers';

interface MerchantApiKeyIdentity {
  readonly merchant: ReturnType<typeof toMerchantSummary>;
  readonly apiKey: {
    readonly apiKeyId: string;
    readonly environment: string;
    readonly scopes: readonly string[];
  };
}

/**
 * Machine-facing identity check. Payment endpoints in the next milestone use the
 * same `@ApiKeyAuth()` guard; this route lets a merchant verify a key actually
 * works without creating a charge.
 */
@RateLimit('machine')
@Controller('merchant')
export class MerchantApiKeyController {
  constructor(private readonly getMerchant: GetMerchantUseCase) {}

  @Public()
  @ApiKeyAuth()
  @Get('me')
  async me(
    @CurrentApiKey() principal: ApiKeyPrincipal,
  ): Promise<MerchantApiKeyIdentity> {
    const merchant = await this.getMerchant.execute(principal.merchantId);

    return {
      merchant: toMerchantSummary(merchant),
      apiKey: {
        apiKeyId: principal.apiKeyId,
        environment: principal.environment,
        scopes: principal.scopes,
      },
    };
  }
}
