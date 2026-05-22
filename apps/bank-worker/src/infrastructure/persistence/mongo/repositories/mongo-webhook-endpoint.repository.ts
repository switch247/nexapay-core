import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import type {
  CreateWebhookEndpointInput,
  WebhookEndpointRecord as WebhookEndpoint,
  WebhookEndpointRepository,
} from '../../../../domain/ports/webhooks';
import { WebhookEndpointRecord as WebhookEndpointRow } from '../schemas/webhook-endpoint.schema';

function toEndpoint(record: WebhookEndpointRow): WebhookEndpoint {
  return {
    webhookId: record.webhookId,
    merchantId: record.merchantId,
    url: record.url,
    ...(record.description !== undefined
      ? { description: record.description }
      : {}),
    active: record.active,
    secretVersion: record.secretVersion,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

@Injectable()
export class MongoWebhookEndpointRepository implements WebhookEndpointRepository {
  constructor(
    @InjectModel(WebhookEndpointRow.name)
    private readonly model: Model<WebhookEndpointRow>,
  ) {}

  async create(input: CreateWebhookEndpointInput): Promise<WebhookEndpoint> {
    await this.model.create({
      webhookId: input.webhookId,
      merchantId: input.merchantId,
      url: input.url,
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      active: true,
      secretVersion: 1,
      createdAt: input.now,
      updatedAt: input.now,
    });

    return {
      webhookId: input.webhookId,
      merchantId: input.merchantId,
      url: input.url,
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      active: true,
      secretVersion: 1,
      createdAt: input.now,
      updatedAt: input.now,
    };
  }

  async listByMerchant(merchantId: string): Promise<WebhookEndpoint[]> {
    const records = await this.model
      .find({ merchantId })
      .sort({ createdAt: 1 })
      .lean<WebhookEndpointRow[]>()
      .exec();

    return records.map(toEndpoint);
  }

  async findActiveByMerchant(merchantId: string): Promise<WebhookEndpoint[]> {
    const records = await this.model
      .find({ merchantId, active: true })
      .sort({ createdAt: 1 })
      .lean<WebhookEndpointRow[]>()
      .exec();

    return records.map(toEndpoint);
  }

  async findById(
    merchantId: string,
    webhookId: string,
  ): Promise<WebhookEndpoint | null> {
    const record = await this.model
      .findOne({ merchantId, webhookId })
      .lean<WebhookEndpointRow>()
      .exec();

    return record === null ? null : toEndpoint(record);
  }

  async delete(merchantId: string, webhookId: string): Promise<boolean> {
    const result = await this.model.deleteOne({ merchantId, webhookId }).exec();

    return result.deletedCount > 0;
  }

  async incrementSecretVersion(
    merchantId: string,
    webhookId: string,
    now: Date,
  ): Promise<WebhookEndpoint | null> {
    const record = await this.model
      .findOneAndUpdate(
        { merchantId, webhookId },
        { $inc: { secretVersion: 1 }, $set: { updatedAt: now } },
        { new: true },
      )
      .lean<WebhookEndpointRow>()
      .exec();

    return record === null ? null : toEndpoint(record);
  }
}
