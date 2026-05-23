import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import type { ApiKeyEnvironment } from '@nexapay/contracts';

import {
  ApiKey,
  DEFAULT_API_KEY_SCOPES,
} from '../../../domain/entities/api-key.entity';
import {
  ConflictError,
  NotFoundError,
} from '../../../domain/errors/domain-error';
import type { ApiKeyHasher } from '../../../domain/ports/security';
import type { ApiKeyRepository } from '../../../domain/ports/repositories';
import {
  API_KEY_HASHER,
  API_KEY_REPOSITORY,
  CLOCK,
  type Clock,
} from '../../../domain/ports/tokens';
import type {
  Cursor,
  PageRequest,
  PageResult,
} from '../../../domain/ports/pagination';
import { ApiKeySecret } from '../../../domain/value-objects/api-key-secret.vo';

export interface CreateApiKeyCommand {
  readonly merchantId: string;
  readonly name: string;
  readonly environment: ApiKeyEnvironment;
}

export interface CreatedApiKey {
  readonly apiKey: ApiKey;
  /** Returned exactly once, never retrievable again. */
  readonly secret: string;
}

@Injectable()
export class CreateApiKeyUseCase {
  constructor(
    @Inject(API_KEY_REPOSITORY)
    private readonly apiKeys: ApiKeyRepository,
    @Inject(API_KEY_HASHER) private readonly hasher: ApiKeyHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CreateApiKeyCommand): Promise<CreatedApiKey> {
    const secret = ApiKeySecret.generate(command.environment);
    const now = this.clock.now();

    const apiKey = ApiKey.issue({
      apiKeyId: randomUUID(),
      merchantId: command.merchantId,
      name: command.name,
      environment: command.environment,
      keyPrefix: secret.prefix,
      lastFour: secret.lastFour,
      keyHash: this.hasher.hash(secret.value),
      scopes: DEFAULT_API_KEY_SCOPES,
      now,
    });

    await this.apiKeys.create(apiKey);

    return { apiKey, secret: secret.value };
  }
}

export interface ListApiKeysQuery {
  readonly merchantId: string;
  readonly environment?: ApiKeyEnvironment;
  readonly limit?: number;
  readonly cursor?: Cursor;
}

@Injectable()
export class ListApiKeysUseCase {
  constructor(
    @Inject(API_KEY_REPOSITORY)
    private readonly apiKeys: ApiKeyRepository,
  ) {}

  async execute(query: ListApiKeysQuery): Promise<PageResult<ApiKey>> {
    const page: PageRequest = {
      limit: Math.min(Math.max(query.limit ?? 50, 1), 200),
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
    };

    return this.apiKeys.listByMerchant(
      query.merchantId,
      query.environment,
      page,
    );
  }
}

export interface RotateApiKeyCommand {
  readonly merchantId: string;
  readonly apiKeyId: string;
}

@Injectable()
export class RotateApiKeyUseCase {
  constructor(
    @Inject(API_KEY_REPOSITORY)
    private readonly apiKeys: ApiKeyRepository,
    @Inject(API_KEY_HASHER) private readonly hasher: ApiKeyHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RotateApiKeyCommand): Promise<CreatedApiKey> {
    const current = await this.apiKeys.findById(command.apiKeyId);

    // A key belonging to another merchant is reported as missing, not forbidden,
    // so tenants cannot probe for identifiers.
    if (current === null || current.merchantId !== command.merchantId) {
      throw new NotFoundError('API key not found');
    }

    if (!current.isActive()) {
      throw new ConflictError('Only active API keys can be rotated');
    }

    const secret = ApiKeySecret.generate(current.environment);
    const now = this.clock.now();

    const replacement = ApiKey.issue({
      apiKeyId: randomUUID(),
      merchantId: current.merchantId,
      name: current.name,
      environment: current.environment,
      keyPrefix: secret.prefix,
      lastFour: secret.lastFour,
      keyHash: this.hasher.hash(secret.value),
      scopes: current.scopes,
      now,
    });

    await this.apiKeys.create(replacement);

    current.markRotated(now, replacement.apiKeyId);
    await this.apiKeys.save(current);

    return { apiKey: replacement, secret: secret.value };
  }
}

export interface RevokeApiKeyCommand {
  readonly merchantId: string;
  readonly apiKeyId: string;
}

@Injectable()
export class RevokeApiKeyUseCase {
  constructor(
    @Inject(API_KEY_REPOSITORY)
    private readonly apiKeys: ApiKeyRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RevokeApiKeyCommand): Promise<void> {
    const apiKey = await this.apiKeys.findById(command.apiKeyId);

    if (apiKey === null || apiKey.merchantId !== command.merchantId) {
      throw new NotFoundError('API key not found');
    }

    apiKey.revoke(this.clock.now());
    await this.apiKeys.save(apiKey);
  }
}
