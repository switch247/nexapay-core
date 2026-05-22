import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';

import { WebhookDelivery } from '../../../../domain/entities/webhook-delivery.entity';
import type { WebhookDeliveryRepository } from '../../../../domain/ports/webhooks';
import { isDuplicateKeyError } from '../mongo-errors';
import { WebhookDeliveryRecord } from '../schemas/webhook-delivery.schema';

function toEntity(record: WebhookDeliveryRecord): WebhookDelivery {
  return WebhookDelivery.rehydrate({
    deliveryId: record.deliveryId,
    merchantId: record.merchantId,
    webhookId: record.webhookId,
    eventId: record.eventId,
    eventType: record.eventType,
    url: record.url,
    payload: record.payload,
    status: record.status,
    attempts: record.attempts,
    nextAttemptAt: record.nextAttemptAt,
    ...(record.lastStatusCode !== undefined && record.lastStatusCode !== null
      ? { lastStatusCode: record.lastStatusCode }
      : {}),
    ...(record.lastError !== undefined && record.lastError !== null
      ? { lastError: record.lastError }
      : {}),
    ...(record.lockedUntil !== undefined && record.lockedUntil !== null
      ? { lockedUntil: record.lockedUntil }
      : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  });
}

@Injectable()
export class MongoWebhookDeliveryRepository implements WebhookDeliveryRepository {
  constructor(
    @InjectModel(WebhookDeliveryRecord.name)
    private readonly model: Model<WebhookDeliveryRecord>,
  ) {}

  async createIfAbsent(delivery: WebhookDelivery): Promise<WebhookDelivery> {
    try {
      await this.model.create(delivery.toProps());
      return delivery;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const existing = await this.model
          .findOne({
            eventId: delivery.eventId,
            webhookId: delivery.webhookId,
          })
          .lean<WebhookDeliveryRecord>()
          .exec();

        if (existing !== null) {
          return toEntity(existing);
        }
      }

      throw error;
    }
  }

  async save(delivery: WebhookDelivery): Promise<void> {
    const props = delivery.toProps();

    await this.model
      .updateOne(
        { deliveryId: props.deliveryId },
        {
          $set: {
            merchantId: props.merchantId,
            webhookId: props.webhookId,
            eventId: props.eventId,
            eventType: props.eventType,
            url: props.url,
            payload: props.payload,
            status: props.status,
            attempts: props.attempts,
            nextAttemptAt: props.nextAttemptAt,
            lastStatusCode: props.lastStatusCode ?? null,
            lastError: props.lastError ?? null,
            lockedUntil: props.lockedUntil ?? null,
            createdAt: props.createdAt,
            updatedAt: props.updatedAt,
          },
        },
      )
      .exec();
  }

  async claimDue(
    now: Date,
    limit: number,
    leaseMs: number,
  ): Promise<WebhookDelivery[]> {
    const due = {
      status: 'PENDING',
      nextAttemptAt: { $lte: now },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
    };

    const candidates = await this.model
      .find(due)
      .sort({ nextAttemptAt: 1 })
      .limit(limit)
      .lean<WebhookDeliveryRecord[]>()
      .exec();

    const lockedUntil = new Date(now.getTime() + leaseMs);
    const claimed: WebhookDelivery[] = [];

    for (const candidate of candidates) {
      const record = await this.model
        .findOneAndUpdate(
          { deliveryId: candidate.deliveryId, ...due },
          { $set: { lockedUntil } },
          { new: true },
        )
        .lean<WebhookDeliveryRecord>()
        .exec();

      if (record !== null) {
        claimed.push(toEntity(record));
      }
    }

    return claimed;
  }

  async listByMerchant(
    merchantId: string,
    limit: number,
  ): Promise<WebhookDelivery[]> {
    const records = await this.model
      .find({ merchantId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<WebhookDeliveryRecord[]>()
      .exec();

    return records.map(toEntity);
  }

  async findById(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDelivery | null> {
    const record = await this.model
      .findOne({ merchantId, deliveryId })
      .lean<WebhookDeliveryRecord>()
      .exec();

    return record === null ? null : toEntity(record);
  }
}
