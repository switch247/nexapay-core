import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { UnauthorizedError } from '../../domain/errors/domain-error';
import type { ApiKeyHasher } from '../../domain/ports/security';
import type { ApiKeyRepository } from '../../domain/ports/repositories';
import {
  API_KEY_HASHER,
  API_KEY_REPOSITORY,
  CLOCK,
  type Clock,
} from '../../domain/ports/tokens';
import {
  ApiKeySecret,
  type ParsedApiKey,
} from '../../domain/value-objects/api-key-secret.vo';
import { API_KEY_AUTH_KEY } from '../decorators/auth.decorators';
import { setPrincipal } from '../http/principal';

/**
 * Machine-to-machine authentication. Only routes marked with `@ApiKeyAuth()`
 * accept an API key; everything else keeps the JWT-only path.
 */
@Injectable()
export class ApiKeyAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(API_KEY_REPOSITORY)
    private readonly apiKeys: ApiKeyRepository,
    @Inject(API_KEY_HASHER) private readonly hasher: ApiKeyHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiresApiKey = this.reflector.getAllAndOverride<boolean>(
      API_KEY_AUTH_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiresApiKey !== true) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const rawHeader = request.headers['x-api-key'];

    if (typeof rawHeader !== 'string') {
      throw new UnauthorizedError('Missing API key');
    }

    let parsed: ParsedApiKey;
    try {
      parsed = ApiKeySecret.parse(rawHeader);
    } catch {
      throw new UnauthorizedError('Invalid API key');
    }

    const apiKey = await this.apiKeys.findByHash(this.hasher.hash(parsed.raw));

    if (apiKey === null || !apiKey.isActive()) {
      throw new UnauthorizedError('Invalid API key');
    }

    if (apiKey.environment !== parsed.environment) {
      throw new UnauthorizedError('Invalid API key');
    }

    const previousLastUsedAt = apiKey.lastUsedAt?.getTime();
    apiKey.touch(this.clock.now());

    if (apiKey.lastUsedAt?.getTime() !== previousLastUsedAt) {
      await this.apiKeys.save(apiKey);
    }

    setPrincipal(request, {
      kind: 'apiKey',
      merchantId: apiKey.merchantId,
      apiKeyId: apiKey.apiKeyId,
      environment: apiKey.environment,
      scopes: apiKey.scopes,
    });

    return true;
  }
}
