import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Role } from '@nexapay/contracts';
import { encodeCursor } from '@nexapay/contracts';

import {
  CreateApiKeyUseCase,
  ListApiKeysUseCase,
  RevokeApiKeyUseCase,
  RotateApiKeyUseCase,
} from '../../../application/use-cases/api-keys/api-key.use-cases';
import { parsePageRequest } from '../../../application/services/cursors';
import { RequireTwoFactor, Roles } from '../../decorators/auth.decorators';
import { CurrentUser } from '../../decorators/current-auth.decorator';
import type { UserPrincipal } from '../../http/principal';
import {
  toApiKeyResponse,
  type ApiKeyResponse,
} from '../../http/response-mappers';
import { CreateApiKeyDto, ListApiKeysQueryDto } from './dto/api-key.dto';

@Controller('merchants/:merchantId/api-keys')
export class ApiKeysController {
  constructor(
    private readonly createApiKey: CreateApiKeyUseCase,
    private readonly listApiKeys: ListApiKeysUseCase,
    private readonly rotateApiKey: RotateApiKeyUseCase,
    private readonly revokeApiKey: RevokeApiKeyUseCase,
  ) {}

  @Roles(Role.MERCHANT_OWNER, Role.DEVELOPER)
  @Get()
  async list(
    @CurrentUser() principal: UserPrincipal,
    @Query() query: ListApiKeysQueryDto,
  ): Promise<{ data: ApiKeyResponse[]; nextCursor?: string }> {
    const page = parsePageRequest(query.limit, query.cursor);

    const result = await this.listApiKeys.execute({
      merchantId: principal.merchantId,
      ...(query.environment !== undefined
        ? { environment: query.environment }
        : {}),
      limit: page.limit,
      ...(page.cursor !== undefined ? { cursor: page.cursor } : {}),
    });

    return {
      data: result.items.map((apiKey) => toApiKeyResponse(apiKey)),
      ...(result.nextCursor !== undefined
        ? {
            nextCursor: encodeCursor({
              createdAt: result.nextCursor.createdAt.toISOString(),
              id: result.nextCursor.id,
            }),
          }
        : {}),
    };
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Post()
  @HttpCode(201)
  async create(
    @CurrentUser() principal: UserPrincipal,
    @Body() dto: CreateApiKeyDto,
  ): Promise<ApiKeyResponse> {
    const created = await this.createApiKey.execute({
      merchantId: principal.merchantId,
      name: dto.name,
      environment: dto.environment,
    });

    return toApiKeyResponse(created.apiKey, created.secret);
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Post(':apiKeyId/rotate')
  @HttpCode(201)
  async rotate(
    @CurrentUser() principal: UserPrincipal,
    @Param('apiKeyId') apiKeyId: string,
  ): Promise<ApiKeyResponse> {
    const rotated = await this.rotateApiKey.execute({
      merchantId: principal.merchantId,
      apiKeyId,
    });

    return toApiKeyResponse(rotated.apiKey, rotated.secret);
  }

  @RequireTwoFactor()
  @Roles(Role.MERCHANT_OWNER)
  @Delete(':apiKeyId')
  @HttpCode(204)
  async revoke(
    @CurrentUser() principal: UserPrincipal,
    @Param('apiKeyId') apiKeyId: string,
  ): Promise<void> {
    await this.revokeApiKey.execute({
      merchantId: principal.merchantId,
      apiKeyId,
    });
  }
}
