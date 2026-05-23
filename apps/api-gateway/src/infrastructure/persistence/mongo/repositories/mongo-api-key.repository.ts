import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { ApiKeyEnvironment } from '@nexapay/contracts';

import { ApiKey } from '../../../../domain/entities/api-key.entity';
import type { ApiKeyRepository } from '../../../../domain/ports/repositories';
import type {
  PageRequest,
  PageResult,
} from '../../../../domain/ports/pagination';
import { ApiKeyRecord } from '../schemas/api-key.schema';

function toEntity(record: ApiKeyRecord): ApiKey {
  const lastUsedAt = record.lastUsedAt ?? undefined;
  const revokedAt = record.revokedAt ?? undefined;
  const rotatedToApiKeyId = record.rotatedToApiKeyId ?? undefined;

  return ApiKey.rehydrate({
    apiKeyId: record.apiKeyId,
    merchantId: record.merchantId,
    name: record.name,
    environment: record.environment,
    keyPrefix: record.keyPrefix,
    lastFour: record.lastFour,
    keyHash: record.keyHash,
    scopes: record.scopes,
    status: record.status,
    createdAt: record.createdAt,
    ...(lastUsedAt !== undefined ? { lastUsedAt } : {}),
    ...(revokedAt !== undefined ? { revokedAt } : {}),
    ...(rotatedToApiKeyId !== undefined ? { rotatedToApiKeyId } : {}),
  });
}

function cursorFilter(cursor: { createdAt: Date; id: string }) {
  return {
    $or: [
      { createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, apiKeyId: { $lt: cursor.id } },
    ],
  };
}

@Injectable()
export class MongoApiKeyRepository implements ApiKeyRepository {
  constructor(
    @InjectModel(ApiKeyRecord.name)
    private readonly model: Model<ApiKeyRecord>,
  ) {}

  async create(apiKey: ApiKey): Promise<void> {
    await this.model.create(apiKey.toProps());
  }

  async findByHash(keyHash: string): Promise<ApiKey | null> {
    const record = await this.model
      .findOne({ keyHash })
      .lean<ApiKeyRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async findById(apiKeyId: string): Promise<ApiKey | null> {
    const record = await this.model
      .findOne({ apiKeyId })
      .lean<ApiKeyRecord>()
      .exec();

    return record ? toEntity(record) : null;
  }

  async listByMerchant(
    merchantId: string,
    environment: ApiKeyEnvironment | undefined,
    page: PageRequest,
  ): Promise<PageResult<ApiKey>> {
    const filter: Record<string, unknown> = { merchantId };

    if (environment !== undefined) {
      filter['environment'] = environment;
    }

    if (page.cursor !== undefined) {
      Object.assign(filter, cursorFilter(page.cursor));
    }

    // Fetch one extra to detect whether there is a next page.
    const limit = page.limit + 1;

    const records = await this.model
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<ApiKeyRecord[]>()
      .exec();

    const hasMore = records.length > page.limit;
    const items = hasMore ? records.slice(0, -1) : records;

    let nextCursor: { createdAt: Date; id: string } | undefined;

    if (hasMore) {
      const last = items[items.length - 1]!;
      nextCursor = {
        createdAt: last.createdAt,
        id: last.apiKeyId,
      };
    }

    return {
      items: items.map(toEntity),
      ...(nextCursor !== undefined ? { nextCursor } : {}),
    };
  }

  async save(apiKey: ApiKey): Promise<void> {
    const props = apiKey.toProps();

    await this.model
      .updateOne(
        { apiKeyId: props.apiKeyId },
        {
          $set: {
            status: props.status,
            lastUsedAt: props.lastUsedAt ?? null,
            revokedAt: props.revokedAt ?? null,
            rotatedToApiKeyId: props.rotatedToApiKeyId ?? null,
          },
        },
      )
      .exec();
  }
}
